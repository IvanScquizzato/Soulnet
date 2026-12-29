// El filtro de Vello (decimoquinta prueba): la misma escena sintética que filterScene() de SpikeVk.h, dibujada con Vello.
// 1080 × 2400, imágenes de pantalla completa a 1:1 con alfa (2 y 8), y 8 más 14 grupos con opacidad de dos imágenes cada uno.
// Sin ventana: dibuja en una textura, un cuadro atrás del otro, y mide la GPU (consultas de tiempo, desde que empieza la
// primera pasada hasta que termina la última), la CPU de armar la escena y la de codificarla. El último cuadro se compara
// con la misma cuenta hecha en la CPU: si a Vello le falta memoria, faltan partes.
//   adb push vello-filtro /data/local/tmp/ && adb shell /data/local/tmp/vello-filtro [cuadros] [simple]
// (simple: cada imagen se lee en un solo punto; Vello suaviza con cuatro lecturas. A 1:1 da la misma imagen: es lo más barato)
use std::sync::Arc;
use std::time::Instant;
use vello::kurbo::{Affine, Rect};
use vello::peniko::{Blob, Color, Fill, ImageAlphaType, ImageBrush, ImageData, ImageFormat, ImageQuality, Mix};
use vello::wgpu;
use vello::{AaConfig, AaSupport, RenderParams, Renderer, RendererOptions, Scene};

const FW: usize = 1080;
const FH: usize = 2400;
const GW: usize = 1000;
const GH: usize = 490;

// (los mismos píxeles que la del renderer propio, con el alfa ya multiplicado)
fn pixels() -> Vec<u8> {
    let mut o = Vec::with_capacity(FW * FH * 4);
    let mut h: u32 = 1;
    for y in 0..FH {
        for x in 0..FW {
            h = h.wrapping_mul(1664525).wrapping_add(1013904223);
            let a = 128 + ((x / 60 + y / 60) & 1) * 64;
            for v in [x * 255 / FW, y * 255 / FH, (h >> 28) as usize * 8] {
                o.push((v * a / 255) as u8);
            }
            o.push(a as u8);
        }
    }
    o
}

// un rectángulo de w × h en (x, y), que muestra la imagen desde (u, v)
fn rect(s: &mut Scene, im: &ImageBrush, x: f64, y: f64, w: f64, h: f64, u: f64, v: f64) {
    s.fill(Fill::NonZero, Affine::IDENTITY, im, Some(Affine::translate((x - u, y - v))), &Rect::new(x, y, x + w, y + h));
}

fn build(s: &mut Scene, im: &ImageBrush, layers: usize, groups: usize) {
    s.reset();
    for _ in 0..layers {
        rect(s, im, 0.0, 0.0, FW as f64, FH as f64, 0.0, 0.0);
    }
    for g in 0..groups {
        let (x, y) = (40.0, (g * 146) as f64);
        s.push_layer(Fill::NonZero, Mix::Normal, 0.5, Affine::IDENTITY, &Rect::new(x, y, x + GW as f64, y + GH as f64));
        rect(s, im, x, y, 700.0, 343.0, 40.0, 60.0);
        rect(s, im, x + 300.0, y + 147.0, 700.0, 343.0, 200.0, 900.0);
        s.pop_layer();
    }
}

// la misma escena en la CPU, con números con coma
fn expected(px: &[u8], layers: usize, groups: usize) -> Vec<f32> {
    let mut o = vec![0f32; FW * FH * 4];
    let over = |d: &mut [f32], c: [f32; 4]| {
        for k in 0..4 {
            d[k] = c[k] + d[k] * (1.0 - c[3]);
        }
    };
    let at = |x: usize, y: usize| -> [f32; 4] { std::array::from_fn(|k| px[(y * FW + x) * 4 + k] as f32 / 255.0) };
    for y in 0..FH {
        for x in 0..FW {
            for _ in 0..layers {
                over(&mut o[(y * FW + x) * 4..][..4], at(x, y));
            }
        }
    }
    for g in 0..groups {
        let mut p = vec![0f32; GW * GH * 4];
        for (dx, dy, u, v) in [(0, 0, 40, 60), (300, 147, 200, 900)] {
            for y in 0..343 {
                for x in 0..700 {
                    over(&mut p[((y + dy) * GW + x + dx) * 4..][..4], at(u + x, v + y));
                }
            }
        }
        for y in 0..GH {
            if y + g * 146 >= FH {
                break;
            }
            for x in 0..GW {
                let c: [f32; 4] = std::array::from_fn(|k| p[(y * GW + x) * 4 + k] * 0.5);
                over(&mut o[((y + g * 146) * FW + x + 40) * 4..][..4], c);
            }
        }
    }
    o
}

fn range(r: &[wgpu_profiler::GpuTimerQueryResult], lo: &mut f64, hi: &mut f64) {
    for q in r {
        if let Some(t) = &q.time {
            *lo = lo.min(t.start);
            *hi = hi.max(t.end);
        }
        range(&q.nested_queries, lo, hi);
    }
}
// (los ms de cada pasada, por su nombre)
fn passes(r: &[wgpu_profiler::GpuTimerQueryResult], out: &mut std::collections::BTreeMap<String, f64>) {
    for q in r {
        if q.nested_queries.is_empty() {
            if let Some(t) = &q.time {
                *out.entry(q.label.clone()).or_default() += (t.end - t.start) * 1e3;
            }
        }
        passes(&q.nested_queries, out);
    }
}
fn med(v: &mut Vec<f64>, q: f64) -> f64 {
    if v.is_empty() {
        return -1.0;
    }
    v.sort_by(|a, b| a.partial_cmp(b).unwrap());
    v[((v.len() as f64 * q) as usize).min(v.len() - 1)]
}

fn main() {
    let frames: usize = std::env::args().nth(1).and_then(|x| x.parse().ok()).unwrap_or(120);
    let mut desc = wgpu::InstanceDescriptor::new_without_display_handle();
    desc.backends = wgpu::Backends::VULKAN;
    let inst = wgpu::Instance::new(desc);
    let adapter = pollster::block_on(inst.request_adapter(&wgpu::RequestAdapterOptions { power_preference: wgpu::PowerPreference::HighPerformance, ..Default::default() })).expect("sin GPU");
    let info = adapter.get_info();
    let want = wgpu::Features::TIMESTAMP_QUERY | wgpu::Features::TIMESTAMP_QUERY_INSIDE_ENCODERS | wgpu::Features::TIMESTAMP_QUERY_INSIDE_PASSES;
    let feats = adapter.features() & want;
    println!("{{\"gpu\":\"{}\",\"driver\":\"{} {}\",\"tiempos\":\"{:?}\"}}", info.name, info.driver, info.driver_info, feats);
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor { required_features: feats, required_limits: adapter.limits(), ..Default::default() })).expect("sin dispositivo");
    let t0 = Instant::now();
    let mut r = Renderer::new(&device, RendererOptions { use_cpu: false, antialiasing_support: AaSupport::area_only(), num_init_threads: None, pipeline_cache: None }).expect("sin Vello");
    println!("{{\"compilarMs\":{:.0}}}", t0.elapsed().as_secs_f64() * 1e3);
    let px = pixels();
    let im = ImageBrush::new(ImageData { data: Blob::new(Arc::new(px.clone())), format: ImageFormat::Rgba8, alpha_type: ImageAlphaType::AlphaPremultiplied, width: FW as u32, height: FH as u32 });
    let im = if std::env::args().nth(2).as_deref() == Some("simple") { im.with_quality(ImageQuality::Low) } else { im };
    let size = wgpu::Extent3d { width: FW as u32, height: FH as u32, depth_or_array_layers: 1 };
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: None, size, mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2, format: wgpu::TextureFormat::Rgba8Unorm,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::COPY_SRC, view_formats: &[],
    });
    let view = tex.create_view(&Default::default());
    let params = RenderParams { base_color: Color::BLACK, width: FW as u32, height: FH as u32, antialiasing_method: AaConfig::Area };
    let mut scene = Scene::new();
    for (name, layers, groups) in [("capas2", 2, 0), ("capas8", 8, 0), ("capas8g14", 8, 14)] {
        let (mut gpu, mut arm, mut enc) = (Vec::new(), Vec::new(), Vec::new());
        let mut last = std::collections::BTreeMap::new();
        for k in 0..frames {
            let a = Instant::now();
            build(&mut scene, &im, layers, groups);
            let b = Instant::now();
            r.render_to_texture(&device, &queue, &scene, &view, &params).expect("no dibujó");
            let c = Instant::now();
            let _ = device.poll(wgpu::PollType::wait_indefinitely());
            // (los primeros, con la imagen subiendo y la GPU despertándose, no cuentan)
            if k >= 20 {
                arm.push((b - a).as_secs_f64() * 1e3);
                enc.push((c - b).as_secs_f64() * 1e3);
                if let Some(q) = r.profile_result.take() {
                    let (mut lo, mut hi) = (f64::MAX, f64::MIN);
                    range(&q, &mut lo, &mut hi);
                    last.clear();
                    passes(&q, &mut last);
                    if hi > lo {
                        gpu.push((hi - lo) * 1e3);
                    }
                }
            }
        }
        let mut l: Vec<_> = last.into_iter().filter(|x| x.1 > 0.05).collect();
        l.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap());
        println!("{{\"name\":\"{name}\",\"pasadas\":\"{}\"}}", l.iter().map(|x| format!("{} {:.2}", x.0, x.1)).collect::<Vec<_>>().join(", "));
        // la imagen
        let bpr = (FW * 4).next_multiple_of(256);
        let buf = device.create_buffer(&wgpu::BufferDescriptor { label: None, size: (bpr * FH) as u64, usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false });
        let mut e = device.create_command_encoder(&Default::default());
        e.copy_texture_to_buffer(tex.as_image_copy(), wgpu::TexelCopyBufferInfo { buffer: &buf, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(bpr as u32), rows_per_image: None } }, size);
        queue.submit([e.finish()]);
        buf.slice(..).map_async(wgpu::MapMode::Read, |_| {});
        let _ = device.poll(wgpu::PollType::wait_indefinitely());
        let data = buf.slice(..).get_mapped_range().unwrap();
        let want = expected(&px, layers, groups);
        let (mut bad, mut mx) = (0usize, 0f32);
        for y in 0..FH {
            for x in 0..FW {
                let d = (0..3).map(|c| (data[y * bpr + x * 4 + c] as f32 - want[(y * FW + x) * 4 + c] * 255.0).abs()).fold(0f32, f32::max);
                mx = mx.max(d);
                if d > 4.0 {
                    bad += 1;
                }
            }
        }
        println!(
            "{{\"name\":\"{name}\",\"n\":{},\"gpuMs\":{:.3},\"p10\":{:.3},\"p90\":{:.3},\"armarMs\":{:.3},\"armarP95\":{:.3},\"codificarMs\":{:.3},\"codificarP95\":{:.3},\"distintosPct\":{:.4},\"max\":{:.1}}}",
            gpu.len(), med(&mut gpu, 0.5), med(&mut gpu, 0.1), med(&mut gpu, 0.9), med(&mut arm, 0.5), med(&mut arm, 0.95), med(&mut enc, 0.5), med(&mut enc, 0.95), 100.0 * bad as f64 / (FW * FH) as f64, mx
        );
    }
}
