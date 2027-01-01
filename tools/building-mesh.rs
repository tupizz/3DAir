// SPDX-License-Identifier: GPL-3.0-only
// One visible Overture cell per call. The worker provides a building
// plan in f64 and takes ownership of copies of the finished attributes.
// No renderer, network calls, allocator bindings or external crates.
use std::cell::RefCell;
use std::f64::consts::PI;

#[derive(Default)]
struct Mesh {
    positions: Vec<f32>,
    uv: Vec<f32>,
    wall: Vec<f32>,
    color: Vec<u32>,
    indices: Vec<u32>,
}

#[derive(Clone, Copy)]
struct Point {
    u: f64,
    v: f64,
    eave: [f64; 3],
    base: [f64; 3],
    level: f64,
    edge: f64,
}

struct Cell {
    x: f64,
    y: f64,
    scale: f64,
    width: f64,
    center: [f64; 3],
}

impl Cell {
    fn project(&self, u: f64, v: f64, height: f64, bottom: f64) -> Point {
        let lon = ((self.x + u) * self.scale - 0.5) * 2.0 * PI;
        let mercator = (1.0 - 2.0 * (self.y + v) * self.scale) * PI;
        // sin(atan(sinh(t))) = tanh(t). Work in doubles until the
        // subtraction of the cell center, as in the viewer's ECEF frame.
        let sin = mercator.tanh();
        let cos = 1.0 / mercator.cosh();
        let (sy, cx) = lon.sin_cos();
        let f = 1.0 / 298.257223563;
        let e2 = f * (2.0 - f);
        let n = 6378137.0 / (1.0 - e2 * sin * sin).sqrt();
        let unit = [cos * cx, cos * sy, sin];
        let up = [n + height, n + height, n * (1.0 - e2) + height];
        let eave = std::array::from_fn(|i| unit[i] * up[i] - self.center[i]);
        let base = std::array::from_fn(|i| eave[i] - unit[i] * (height - bottom));
        Point {
            u,
            v,
            eave,
            base,
            level: 0.0,
            edge: 0.0,
        }
    }
}

struct Plan<'a>(&'a [f64]);

impl Plan<'_> {
    fn next(&mut self) -> f64 {
        let value = self.0[0];
        self.0 = &self.0[1..];
        value
    }
    fn size(&mut self) -> usize {
        self.next() as usize
    }
}

impl Mesh {
    fn emit(&mut self, p: Point, edge: f64, rise: f64, paint: u32, base: bool) {
        let xyz = if base { p.base } else { p.eave };
        self.positions.extend(xyz.map(|f| f as f32));
        self.uv.extend([p.u as f32, p.v as f32]);
        self.wall.extend([edge as f32, rise as f32]);
        self.color.push(paint);
    }

    fn rebuild(&mut self, cell: Cell, mut plan: Plan) {
        self.positions.clear();
        self.uv.clear();
        self.wall.clear();
        self.color.clear();
        self.indices.clear();
        let mut points = Vec::new();
        let mut ends = Vec::new();
        while !plan.0.is_empty() {
            let roof_type = plan.size();
            let rings = plan.size();
            let triangles = plan.size();
            let eave = plan.next();
            let bottom = plan.next();
            let upper = plan.next();
            let lower = plan.next();
            let floor_scale = plan.next();
            let top = plan.next();
            let front = plan.next() as u32;
            let roof = plan.next() as u32;
            let first = self.color.len() as u32;
            points.clear();
            ends.clear();
            for _ in 0..rings {
                for _ in 0..plan.size() {
                    let u = plan.next();
                    let v = plan.next();
                    let slope = matches!(roof_type, 1 | 2);
                    let h = if slope { plan.next() } else { 0.0 };
                    let mut p = cell.project(u, v, eave + h, bottom);
                    p.level = upper + h * floor_scale;
                    if slope {
                        p.edge = plan.next();
                    }
                    points.push(p);
                }
                ends.push(points.len());
            }
            // XYZ y increases south. Reverse the roof winding.
            let face = |a: u32, b: u32, c: u32| [first + a, first + c, first + b];
            match roof_type {
                0..=2 => {
                    for &p in &points {
                        if roof_type == 2 {
                            self.emit(p, p.edge, p.level, front, false);
                        } else {
                            self.emit(p, 0.0, -1.0, roof, false);
                        }
                    }
                    for _ in 0..triangles {
                        self.indices.extend(face(
                            plan.next() as u32,
                            plan.next() as u32,
                            plan.next() as u32,
                        ));
                    }
                }
                3 | 4 => {
                    let apex = cell.project(plan.next(), plan.next(), top, top);
                    let steep = roof_type == 4;
                    for p in points.iter().copied().chain([apex]) {
                        self.emit(
                            p,
                            0.0,
                            if steep { -2.0 } else { -1.0 },
                            if steep { front } else { roof },
                            false,
                        );
                    }
                    let n = points.len() as u32;
                    for i in 0..n {
                        self.indices.extend(face(i, (i + 1) % n, n));
                    }
                }
                5..=7 => {
                    let offset = plan.size();
                    let a = points[offset];
                    let b = points[(offset + 1) % 4];
                    let c = points[(offset + 2) % 4];
                    let d = points[(offset + 3) % 4];
                    let start = cell.project(plan.next(), plan.next(), top, top);
                    let end = cell.project(plan.next(), plan.next(), top, top);
                    for p in [a, b, c, d, start, end] {
                        self.emit(p, 0.0, -1.0, roof, false);
                    }
                    self.indices.extend(face(0, 1, 5));
                    self.indices.extend(face(2, 3, 4));
                    if roof_type != 6 {
                        self.indices.extend(face(0, 5, 4));
                        self.indices.extend(face(2, 4, 5));
                    }
                    if roof_type == 5 {
                        for p in [b, c, end, d, a, start] {
                            self.emit(p, 0.0, -2.0, front, false);
                        }
                        self.indices.extend(face(6, 7, 8));
                        self.indices.extend(face(9, 10, 11));
                    } else {
                        self.indices.extend(face(1, 2, 5));
                        self.indices.extend(face(3, 0, 4));
                    }
                }
                _ => unreachable!(),
            }
            let mut start = 0;
            for &end in &ends {
                for i in start..end {
                    let a = points[i];
                    let b = points[if i + 1 == end { start } else { i + 1 }];
                    let dx = a.u - b.u;
                    let dy = a.v - b.v;
                    let distance = (dx * dx + dy * dy).sqrt() * cell.width;
                    let k = self.color.len() as u32;
                    self.emit(a, 0.0, a.level, front, false);
                    self.emit(b, distance, b.level, front, false);
                    self.emit(a, 0.0, lower, front, true);
                    self.emit(b, distance, lower, front, true);
                    self.indices.extend([k, k + 1, k + 2, k + 2, k + 1, k + 3]);
                }
                start = end;
            }
        }
    }
}

thread_local! {
    static INPUT: RefCell<Vec<f64>> = RefCell::default();
    static OUTPUT: RefCell<Mesh> = RefCell::default();
}

#[unsafe(no_mangle)]
pub extern "C" fn input(count: usize) -> *mut f64 {
    INPUT.with_borrow_mut(|data| {
        data.resize(count, 0.0);
        data.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn extrude(x: f64, y: f64, scale: f64, width: f64, a: f64, b: f64, c: f64) -> usize {
    let cell = Cell {
        x,
        y,
        scale,
        width,
        center: [a, b, c],
    };
    INPUT.with_borrow(|plan| {
        OUTPUT.with_borrow_mut(|mesh| {
            mesh.rebuild(cell, Plan(plan));
            mesh.color.len()
        })
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn attribute(field: u32) -> usize {
    OUTPUT.with_borrow(|m| match field {
        0 => m.positions.as_ptr() as usize,
        1 => m.uv.as_ptr() as usize,
        2 => m.wall.as_ptr() as usize,
        3 => m.color.as_ptr() as usize,
        4 => m.indices.as_ptr() as usize,
        _ => m.indices.len(),
    })
}
