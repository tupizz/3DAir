// SPDX-License-Identifier: GPL-3.0-only
//! The client holds resident imagery, survey data and WebGPU handles.
//! This module walks the quadtree, budgets uploads and records draws for each camera.
//! All calls into the host are synchronous. The host never retains a pointer.

use std::cell::RefCell;

type Vec3 = [f64; 3];

#[repr(C)]
#[derive(Default)]
struct Camera {
    eye: Vec3,
    up: Vec3,
    right: Vec3,
    direction: Vec3,
    planes: [[f64; 4]; 6],
    aspect: f64,
    tangent: f64,
    resolution: f64,
    ground: f64,
    disk: f64,
    range_limit: f64,
    threshold: f64,
    radius: f64,
    ceiling: f64,
}

#[repr(C)]
#[derive(Default)]
struct Tile {
    center: Vec3,
    normal: Vec3,
    east: Vec3,
    north: Vec3,
    width: f64,
    imagery_limit: f64,
}

#[derive(Clone, Copy)]
struct Survey {
    low: f64,
    high: f64,
}

#[derive(Default)]
struct Cell {
    tile: Tile,
    survey: Option<Survey>,
    children: [u32; 4],
    used: u32,
}

#[repr(C)]
struct Visible {
    index: u32,
    children: u32,
    range: f64,
    pixels: f64,
}

// Index zero is the parent of the world and the empty child sentinel.
// Slots stay stable across Vec growth. Only retired leaves can be reused.
struct Tree {
    cells: Vec<Cell>,
    free: Vec<u32>,
    result: Vec<Visible>,
    frame: u32,
}

thread_local! {
    static TREE: RefCell<Tree> = RefCell::new(Tree {
        cells: vec![Cell::default()],
        free: Vec::new(),
        result: Vec::new(),
        frame: 0,
    });
}

impl Tree {
    fn child(&mut self, parent: u32, x: u32, y: u32, z: u32) -> u32 {
        let quadrant = ((y & 1) * 2 + (x & 1)) as usize;
        let mut index = self.cells[parent as usize].children[quadrant];
        if index == 0 {
            index = self.free.pop().unwrap_or_else(|| {
                self.cells.push(Cell::default());
                (self.cells.len() - 1) as u32
            });
            let cell = &mut self.cells[index as usize];
            cell.survey = None;
            unsafe { tile(index, parent, x, y, z, &mut cell.tile) };
            self.cells[parent as usize].children[quadrant] = index;
        }
        self.cells[index as usize].used = self.frame;
        index
    }

    fn prune(&mut self, parent: usize) {
        for (quadrant, index) in self.cells[parent].children.into_iter().enumerate() {
            if index == 0 {
                continue;
            }
            self.prune(index as usize);
            let cell = &self.cells[index as usize];
            if self.frame.wrapping_sub(cell.used) > 180
                && cell.children == [0; 4]
                && unsafe { retire(index) } != 0
            {
                self.cells[parent].children[quadrant] = 0;
                self.free.push(index);
            }
        }
    }
}

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct Draw {
    pipeline: u32,
    indices: u32,
    instances: u32,
}

#[repr(C)]
#[derive(Default, Clone, Copy)]
struct Transfer {
    pending: u32,
    priority: u32,
    alignment: u32,
}

#[link(wasm_import_module = "scene")]
unsafe extern "C" {
    fn camera(out: *mut Camera);
    fn tile(index: u32, parent: u32, x: u32, y: u32, z: u32, out: *mut Tile);
    fn retire(index: u32) -> u32;
    fn imagery_zoom(index: u32, scale: f64) -> u32;
    fn visible(items: *const Visible, count: usize);
    fn meshes(out: *mut Draw);
    fn pipeline(id: u32);
    fn bind(id: u32);
    fn draw_indexed(indices: u32, instances: u32);
    fn jobs(out: *mut Transfer);
    fn write(id: u32, bytes: u32);
}

fn dot(a: &[f64], b: &[f64]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[derive(Clone, Copy)]
struct Policy {
    min_zoom: u32,
    city: bool,
    regional: bool,
}

impl Camera {
    fn visit(
        &self,
        tree: &mut Tree,
        parent: u32,
        [x, y, z]: [u32; 3],
        policy: Policy,
        ancestor: Option<Survey>,
    ) -> bool {
        let index = tree.child(parent, x, y, z);
        let cell = &tree.cells[index as usize];
        let t = &cell.tile;
        let w = t.width;
        let survey = cell.survey.or(ancestor);
        // Before a measurement arrives, do not assume nearby relief
        // stops at the ground height directly under the aircraft.
        let Survey { low, high: top } = survey.unwrap_or(Survey {
            low: -500.,
            high: self.ceiling,
        });
        let high = if policy.city { top + 550. } else { top };
        let mid = (low + high) * 0.5;
        let center: Vec3 = std::array::from_fn(|i| t.center[i] + t.normal[i] * mid);
        let curvature = w * w / (4. * self.radius);
        let radius = (w * if z < 6 { 1.1 } else { 0.75 }).hypot((high - low) * 0.5) + curvature;
        if z >= 4 && self.planes.iter().any(|p| dot(p, &center) + p[3] < -radius) {
            return false;
        }
        let delta: Vec3 = std::array::from_fn(|i| self.eye[i] - t.center[i]);
        let altitude = dot(&delta, &t.normal);
        let half = w * (0.505 + 2. / ((1u32 << z) as f64));
        let extent = |axis: Vec3| (dot(&delta, &axis).abs() - half).max(0.);
        let horizontal = extent(t.east).hypot(extent(t.north));
        let mut probe = false;
        if z >= 5 {
            if horizontal > self.range_limit || self.disk > 0. && horizontal > self.disk * 1.01 {
                return false;
            }
            let rise = dot(&self.direction, &t.normal)
                - self.tangent
                    * (dot(&self.up, &t.normal).abs()
                        + self.aspect * dot(&self.right, &t.normal).abs());
            if rise >= 0. && altitude > high {
                return false;
            }
            probe = survey.is_none() && rise >= 0. && altitude > self.ground;
            let vertical = (high - low) * 0.5 + curvature;
            for p in &self.planes {
                let n = dot(p, &t.normal);
                let limit =
                    half * (dot(p, &t.east).abs() + dot(p, &t.north).abs()) + vertical * n.abs();
                let inside = dot(p, &center) + p[3] + limit;
                if inside < 0. {
                    return false;
                }
                if survey.is_none() && z >= 12 {
                    let (end, assumed) = if n > 0. {
                        (top, self.ground + w * 0.4 + 260.)
                    } else {
                        (low, self.ground - w * 0.4 - 200.)
                    };
                    probe |= inside < n * (end - assumed);
                }
            }
        }
        let reference = if survey.is_some() { mid } else { self.ground };
        let range = horizontal.hypot(altitude - reference);
        let pixels = self.resolution * w / range.max(60.);
        let mut children = 0;
        if z < 24
            && (z < policy.min_zoom
                || pixels > self.threshold
                    && (!probe || z < 12)
                    && z < if policy.regional && t.imagery_limit > 0. {
                        t.imagery_limit as u32
                    } else {
                        unsafe { imagery_zoom(index, pixels / self.threshold) }
                    })
        {
            for i in 0..4 {
                if self.visit(
                    tree,
                    index,
                    [x * 2 + i % 2, y * 2 + i / 2, z + 1],
                    policy,
                    survey,
                ) {
                    children += 1;
                }
            }
            if children == 0 {
                return false;
            }
        }
        // Postorder gives the host a complete subtree or nothing.
        tree.result.push(Visible {
            index,
            children,
            range,
            pixels,
        });
        true
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn survey(index: u32, low: f64, high: f64) {
    TREE.with_borrow_mut(|tree| {
        let cell = &mut tree.cells[index as usize];
        cell.survey = if low.is_finite() && high.is_finite() {
            let margin = (cell.tile.width / 40.).min((high - low) * 0.5).max(8.);
            Some(Survey {
                low: low - margin,
                high: high + margin,
            })
        } else {
            None
        };
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn select(min_zoom: u32, city: u32, regional: u32) {
    let mut view = Camera::default();
    unsafe { camera(&mut view) };
    TREE.with_borrow_mut(|tree| {
        tree.frame = tree.frame.wrapping_add(1);
        tree.result.clear();
        let policy = Policy {
            min_zoom,
            city: city != 0,
            regional: regional != 0,
        };
        view.visit(tree, 0, [0; 3], policy, None);
        unsafe { visible(tree.result.as_ptr(), tree.result.len()) };
        if tree.frame % 90 == 0 {
            tree.prune(0);
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn draw(count: u32, pipelines: u32) {
    let mut items = vec![Draw::default(); count as usize];
    unsafe { meshes(items.as_mut_ptr()) };
    // Keep the order of equally shaded meshes stable. Empty draws, for
    // example a building cell without any footprints, need no GPU work.
    for pass in 0..pipelines {
        let mut first = true;
        for (id, item) in items.iter().enumerate() {
            if item.pipeline != pass || item.indices == 0 || item.instances == 0 {
                continue;
            }
            unsafe {
                if first {
                    pipeline(pass);
                    first = false;
                }
                bind(id as u32);
                draw_indexed(item.indices, item.instances);
            }
        }
    }
}

// The same frame budget covers both views. The host removes aborted jobs
// between frames and only publishes a whole tile after its last write.
#[unsafe(no_mangle)]
pub extern "C" fn upload(count: u32, mut budget: u32) {
    let mut tasks = vec![Transfer::default(); count as usize];
    unsafe { jobs(tasks.as_mut_ptr()) };
    let mut order: Vec<usize> = (0..tasks.len()).filter(|&i| tasks[i].pending > 0).collect();
    order.sort_unstable_by_key(|&i| (tasks[i].priority, i));
    for index in order {
        if budget < 4 {
            break;
        }
        let job = tasks[index];
        // Buffers need four-byte alignment and external images need full rows.
        let quantum = job.alignment.max(4);
        let bytes = job.pending.min(budget) / quantum * quantum;
        if bytes > 0 {
            unsafe { write(index as u32, bytes) };
            budget -= bytes;
        }
    }
}
