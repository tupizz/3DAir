// SPDX-License-Identifier: GPL-3.0-only
//! The client holds resident imagery, survey data and WebGPU handles.
//! This module walks the quadtree, budgets uploads and records draws for each camera.
//! All calls into the host are synchronous. The host never retains a pointer.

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
    low: f64,
    high: f64,
}

#[derive(Clone, Copy)]
struct Survey {
    low: f64,
    high: f64,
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
    fn tile(x: u32, y: u32, z: u32, out: *mut Tile);
    fn imagery_zoom(z: u32, scale: f64) -> u32;
    fn visible(z: u32, range: f64, pixels: f64, children: u32);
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

impl Camera {
    fn visit(
        &self,
        x: u32,
        y: u32,
        z: u32,
        min_zoom: u32,
        city: bool,
        ancestor: Option<Survey>,
    ) -> bool {
        let mut t = Tile::default();
        unsafe { tile(x, y, z, &mut t) };
        let w = t.width;
        let survey = if t.low.is_finite() && t.high.is_finite() {
            let margin = (w / 40.).min((t.high - t.low) * 0.5).max(8.);
            Some(Survey {
                low: t.low - margin,
                high: t.high + margin,
            })
        } else {
            ancestor
        };
        // Before a measurement arrives, do not assume nearby relief
        // stops at the ground height directly under the aircraft.
        let Survey { low, high: top } = survey.unwrap_or(Survey {
            low: -500.,
            high: self.ceiling,
        });
        let high = if city { top + 550. } else { top };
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
            && (z < min_zoom
                || pixels > self.threshold
                    && (!probe || z < 12)
                    && z < unsafe { imagery_zoom(z, pixels / self.threshold) })
        {
            for i in 0..4 {
                if self.visit(x * 2 + i % 2, y * 2 + i / 2, z + 1, min_zoom, city, survey) {
                    children += 1;
                }
            }
            if children == 0 {
                return false;
            }
        }
        // Postorder gives the host a complete subtree or nothing.
        unsafe { visible(z, range, pixels, children) };
        true
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn select(min_zoom: u32, city: u32) {
    let mut view = Camera::default();
    unsafe { camera(&mut view) };
    view.visit(0, 0, 0, min_zoom, city != 0, None);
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
