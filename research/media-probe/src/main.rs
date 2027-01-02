//! Research harness for original-media thumbnails, metadata and previews.
//!
//! Every subcommand prints one JSON object so a CI run can collect comparable
//! numbers. Fixtures are generated here from synthetic pixels, so no user media
//! or third-party sample is required.

use std::env;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use fast_image_resize::{FilterType, PixelType, ResizeAlg, ResizeOptions, Resizer};
use image::{ImageFormat, RgbImage};
use zune_core::bytestream::ZCursor;
use zune_core::colorspace::ColorSpace;
use zune_core::options::DecoderOptions;
use zune_jpeg::{JpegDecoder, JpegScale};

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    let code = match args.first().map(String::as_str) {
        Some("fixture") => cmd_fixture(&args[1..]),
        Some("jpeg-thumb") => cmd_jpeg_thumb(&args[1..]),
        Some("exif") => cmd_exif(&args[1..]),
        Some("container") => cmd_container(&args[1..]),
        Some("-h") | Some("--help") | None => {
            print_help();
            0
        }
        Some(other) => {
            eprintln!("unknown subcommand: {other}");
            2
        }
    };
    std::process::exit(code);
}

fn print_help() {
    println!("media-probe fixture --dir DIR");
    println!("media-probe jpeg-thumb --file F --edge N --method full|scaled|stream --iters N");
    println!("media-probe exif --file F --iters N");
    println!("media-probe container --file F [--prefix N]");
}

fn flag(args: &[String], name: &str) -> Option<String> {
    args.iter()
        .position(|a| a == name)
        .and_then(|i| args.get(i + 1))
        .cloned()
}

fn require(args: &[String], name: &str) -> String {
    match flag(args, name) {
        Some(value) => value,
        None => {
            eprintln!("missing required flag {name}");
            std::process::exit(2);
        }
    }
}

fn number(args: &[String], name: &str, default: u64) -> u64 {
    flag(args, name)
        .and_then(|v| v.parse().ok())
        .unwrap_or(default)
}

/// Peak resident set size in kibibytes, as reported by the OS.
#[cfg(windows)]
fn peak_rss_kib() -> u64 {
    use windows_sys::Win32::System::ProcessStatus::{K32GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS};
    use windows_sys::Win32::System::Threading::GetCurrentProcess;
    let mut counters: PROCESS_MEMORY_COUNTERS = unsafe { std::mem::zeroed() };
    counters.cb = std::mem::size_of::<PROCESS_MEMORY_COUNTERS>() as u32;
    let ok = unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut counters, counters.cb) };
    if ok != 0 {
        counters.PeakWorkingSetSize as u64 / 1024
    } else {
        0
    }
}

/// Peak resident set size in kibibytes, as reported by the kernel.
#[cfg(not(windows))]
fn peak_rss_kib() -> u64 {
    fs::read_to_string("/proc/self/status")
        .ok()
        .and_then(|status| {
            status
                .lines()
                .find(|line| line.starts_with("VmHWM:"))
                .and_then(|line| line.split_whitespace().nth(1).and_then(|v| v.parse().ok()))
        })
        .unwrap_or(0)
}

fn median(mut samples: Vec<Duration>) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    samples.sort();
    let mid = samples.len() / 2;
    let value = if samples.len() % 2 == 0 {
        (samples[mid - 1] + samples[mid]).as_secs_f64() / 2.0
    } else {
        samples[mid].as_secs_f64()
    };
    value * 1000.0
}

/// Deterministic pseudo-random pixels so JPEG entropy coding stays realistic
/// instead of collapsing to a few bytes of flat colour.
fn synthetic_image(width: u32, height: u32) -> RgbImage {
    let mut img = RgbImage::new(width, height);
    let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
    for (x, y, pixel) in img.enumerate_pixels_mut() {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        let noise = (state & 0xFF) as u8;
        let base = ((x * 255 / width.max(1)) as u8, (y * 255 / height.max(1)) as u8, 96u8);
        *pixel = image::Rgb([
            base.0.wrapping_add(noise / 8),
            base.1.wrapping_add(noise / 8),
            base.2,
        ]);
    }
    img
}

fn cmd_fixture(args: &[String]) -> i32 {
    let dir = PathBuf::from(require(args, "--dir"));
    let _ = fs::create_dir_all(&dir);
    let specs = [(4000u32, 3000u32, "photo-12mp.jpg"), (6000, 4000, "photo-24mp.jpg")];
    for (width, height, name) in specs {
        let path = dir.join(name);
        let img = synthetic_image(width, height);
        let file = match fs::File::create(&path) {
            Ok(file) => file,
            Err(e) => {
                eprintln!("cannot create {}: {e}", path.display());
                return 1;
            }
        };
        let mut writer = std::io::BufWriter::new(file);
        let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut writer, 88);
        if let Err(e) = encoder.encode_image(&img) {
            eprintln!("encode {name} failed: {e}");
            return 1;
        }
        drop(writer);
        if let Err(e) = write_exif(&path) {
            eprintln!("exif for {name} failed: {e}");
            return 1;
        }
        let bytes = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        println!(
            "{{\"fixture\":\"{name}\",\"width\":{width},\"height\":{height},\"bytes\":{bytes}}}"
        );
    }
    0
}

fn write_exif(path: &Path) -> Result<(), String> {
    use little_exif::exif_tag::ExifTag;
    use little_exif::metadata::Metadata;
    let rational = |nominator, denominator| little_exif::rational::uR64 { nominator, denominator };
    let mut metadata = Metadata::new();
    metadata.set_tag(ExifTag::Make("ResearchCam".to_string()));
    metadata.set_tag(ExifTag::Model("Synthetic-1".to_string()));
    metadata.set_tag(ExifTag::Orientation(vec![6u16]));
    metadata.set_tag(ExifTag::DateTimeOriginal("2024:05:06 07:08:09".to_string()));
    metadata.set_tag(ExifTag::LensModel("Synthetic 35mm f/2".to_string()));
    metadata.set_tag(ExifTag::GPSLatitude(vec![
        rational(51, 1),
        rational(30, 1),
        rational(0, 1),
    ]));
    metadata
        .write_to_file(path)
        .map_err(|e| format!("{e:?}"))
}

fn resize_to_edge(pixels: &[u8], width: u32, height: u32, edge: u32) -> (Vec<u8>, u32, u32) {
    let scale = (edge as f64 / width.max(height) as f64).min(1.0);
    let target_w = ((width as f64 * scale).round() as u32).max(1);
    let target_h = ((height as f64 * scale).round() as u32).max(1);
    let src = fast_image_resize::images::Image::from_vec_u8(
        width,
        height,
        pixels.to_vec(),
        PixelType::U8x3,
    )
    .expect("source image");
    let mut dst = fast_image_resize::images::Image::new(target_w, target_h, PixelType::U8x3);
    let options = ResizeOptions::new().resize_alg(ResizeAlg::Convolution(FilterType::Lanczos3));
    Resizer::new().resize(&src, &mut dst, &options).expect("resize");
    (dst.into_vec(), target_w, target_h)
}

/// Encodes the thumbnail the way it would be uploaded as a Telegram document
/// thumbnail, and reports the resulting size.
fn encode_thumbnail(pixels: &[u8], width: u32, height: u32, quality: u8) -> usize {
    let mut out = Vec::new();
    let mut encoder = image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, quality);
    if encoder
        .encode(pixels, width, height, image::ExtendedColorType::Rgb8)
        .is_err()
    {
        return 0;
    }
    out.len()
}

fn cmd_jpeg_thumb(args: &[String]) -> i32 {
    let file = require(args, "--file");
    let edge = number(args, "--edge", 320) as u32;
    let method = flag(args, "--method").unwrap_or_else(|| "full".to_string());
    let iters = number(args, "--iters", 5).max(1);
    let data = match fs::read(&file) {
        Ok(data) => data,
        Err(e) => {
            eprintln!("cannot read {file}: {e}");
            return 1;
        }
    };

    let mut samples = Vec::new();
    let mut out_dimensions = (0u32, 0u32);
    let mut thumb_bytes = 0usize;
    let mut scale_label = "1/1".to_string();
    for _ in 0..iters {
        let start = Instant::now();
        match method.as_str() {
            // Reference path: decode every pixel, then downsample.
            "full" => {
                let img = image::load_from_memory_with_format(&data, ImageFormat::Jpeg)
                    .expect("jpeg decode");
                let rgb = img.to_rgb8();
                let (pixels, width, height) = resize_to_edge(rgb.as_raw(), rgb.width(), rgb.height(), edge);
                out_dimensions = (width, height);
                thumb_bytes = encode_thumbnail(&pixels, width, height, 80);
            }
            // Reduced IDCT: decode at n/8 of the coded size, then downsample.
            "scaled" => {
                let scale = pick_scale(&data, edge);
                scale_label = format!("{}/{}", scale.numerator(), scale.denominator());
                let mut options = DecoderOptions::default()
                    .jpeg_set_out_colorspace(ColorSpace::RGB)
                    .jpeg_set_scale(scale);
                options.set_use_unsafe(true);
                let mut decoder = JpegDecoder::new_with_options(ZCursor::new(&data), options);
                decoder.decode_headers().expect("jpeg headers");
                let (width, height) = decoder.scaled_dimensions(scale).expect("scaled dims");
                let mut buffer = vec![0u8; decoder.scaled_output_buffer_size(scale).expect("size")];
                decoder.decode_scaled_into(scale, &mut buffer).expect("scaled decode");
                let (pixels, tw, th) = resize_to_edge(&buffer, width as u32, height as u32, edge);
                out_dimensions = (tw, th);
                thumb_bytes = encode_thumbnail(&pixels, tw, th, 80);
            }
            // Scanline streaming: decode row by row and accumulate straight into
            // the thumbnail, so memory stays bounded by the row and the target.
            "stream" => {
                let mut decoder = JpegDecoder::new(ZCursor::new(&data));
                decoder.decode_headers().expect("jpeg headers");
                let (source_w, source_h) = decoder.dimensions().expect("dims");
                let (source_w, source_h) = (source_w as u32, source_h as u32);
                let factor = (edge as f64 / source_w.max(source_h) as f64).min(1.0);
                let target_w = ((source_w as f64 * factor).round() as u32).max(1);
                let target_h = ((source_h as f64 * factor).round() as u32).max(1);
                let mut sums = vec![0u32; (target_w * target_h * 3) as usize];
                let mut counts = vec![0u32; (target_w * target_h) as usize];
                let tx_map: Vec<u32> = (0..source_w)
                    .map(|x| (x * target_w / source_w).min(target_w - 1))
                    .collect();
                let mut scanlines = decoder.scanline_output();
                scanlines.start().expect("scanline start");
                let row_bytes = scanlines.output_row_bytes().expect("row bytes");
                let mut rows = vec![0u8; row_bytes * 4];
                let mut y = 0u32;
                loop {
                    let produced = match scanlines.read_scanlines(&mut rows, row_bytes).expect("row") {
                        zune_jpeg::ScanlineReadStatus::RowsProcessed { rows } => rows,
                        _ => break,
                    };
                    for row in 0..produced {
                        let ty = (y * target_h / source_h).min(target_h - 1);
                        let line = &rows[row * row_bytes..(row + 1) * row_bytes];
                        for x in 0..source_w.min((row_bytes / 3) as u32) {
                            let tx = tx_map[x as usize];
                            let idx = (ty * target_w + tx) as usize;
                            let px = (x * 3) as usize;
                            sums[idx * 3] += line[px] as u32;
                            sums[idx * 3 + 1] += line[px + 1] as u32;
                            sums[idx * 3 + 2] += line[px + 2] as u32;
                            counts[idx] += 1;
                        }
                        y += 1;
                    }
                }
                out_dimensions = (target_w, target_h);
                let mut pixels = vec![0u8; (target_w * target_h * 3) as usize];
                for i in 0..counts.len() {
                    let count = counts[i].max(1);
                    for channel in 0..3 {
                        pixels[i * 3 + channel] = (sums[i * 3 + channel] / count) as u8;
                    }
                }
                thumb_bytes = encode_thumbnail(&pixels, target_w, target_h, 80);
            }
            other => {
                eprintln!("unknown method {other}");
                return 2;
            }
        }
        samples.push(start.elapsed());
    }

    println!(
        "{{\"file\":\"{}\",\"method\":\"{}\",\"edge\":{},\"scale\":\"{}\",\"median_ms\":{:.2},\"peak_rss_kib\":{},\"target_width\":{},\"target_height\":{},\"thumb_bytes\":{},\"source_bytes\":{}}}",
        short(&file),
        method,
        edge,
        scale_label,
        median(samples),
        peak_rss_kib(),
        out_dimensions.0,
        out_dimensions.1,
        thumb_bytes,
        data.len()
    );
    0
}

/// Chooses the smallest reduced ratio that still keeps twice the target edge,
/// so the final resize never upsamples.
fn pick_scale(data: &[u8], edge: u32) -> JpegScale {
    let mut decoder = JpegDecoder::new(ZCursor::new(data));
    let _ = decoder.decode_headers();
    let (width, height) = decoder.dimensions().unwrap_or((0, 0));
    let longest = width.max(height) as f64;
    let needed = (edge as f64 * 2.0).min(longest.max(1.0)) / longest.max(1.0);
    if needed >= 7.0 / 8.0 {
        JpegScale::SevenEighths
    } else if needed >= 3.0 / 4.0 {
        JpegScale::ThreeQuarters
    } else if needed >= 5.0 / 8.0 {
        JpegScale::FiveEighths
    } else if needed >= 1.0 / 2.0 {
        JpegScale::Half
    } else if needed >= 3.0 / 8.0 {
        JpegScale::ThreeEighths
    } else if needed >= 1.0 / 4.0 {
        JpegScale::Quarter
    } else {
        JpegScale::Eighth
    }
}

fn cmd_exif(args: &[String]) -> i32 {
    let file = require(args, "--file");
    let iters = number(args, "--iters", 20).max(1);
    let data = match fs::read(&file) {
        Ok(data) => data,
        Err(e) => {
            eprintln!("cannot read {file}: {e}");
            return 1;
        }
    };
    let mut samples = Vec::new();
    let mut found: Vec<String> = Vec::new();
    for _ in 0..iters {
        let start = Instant::now();
        let mut cursor = std::io::Cursor::new(&data);
        if let Ok(exif) = exif::Reader::new().read_from_container(&mut cursor) {
            found.clear();
            for field in exif.fields() {
                found.push(format!("{}={}", field.tag, field.display_value()));
            }
        }
        samples.push(start.elapsed());
    }
    let joined = found.join("; ").replace('"', "'");
    println!(
        "{{\"file\":\"{}\",\"median_ms\":{:.3},\"peak_rss_kib\":{},\"fields\":{},\"sample\":\"{}\"}}",
        short(&file),
        median(samples),
        peak_rss_kib(),
        found.len(),
        joined.chars().take(300).collect::<String>()
    );
    0
}

/// Minimal ISO base media file format box scan. Reports whether the movie box
/// (which holds the tables needed to decode the first frame) sits before or
/// after the media data.
fn cmd_container(args: &[String]) -> i32 {
    let file = require(args, "--file");
    let prefix = number(args, "--prefix", 0) as usize;
    let full = match fs::read(&file) {
        Ok(full) => full,
        Err(e) => {
            eprintln!("cannot read {file}: {e}");
            return 1;
        }
    };
    let data: &[u8] = if prefix > 0 { &full[..prefix.min(full.len())] } else { &full };

    let mut offset = 0usize;
    let mut moov: Option<(usize, usize)> = None;
    let mut mdat: Option<(usize, usize)> = None;
    let mut boxes = Vec::new();
    while offset + 8 <= data.len() {
        let size = u32::from_be_bytes(data[offset..offset + 4].try_into().unwrap()) as u64;
        let kind = String::from_utf8_lossy(&data[offset + 4..offset + 8]).to_string();
        let (header, size) = if size == 1 {
            if offset + 16 > data.len() {
                break;
            }
            let large = u64::from_be_bytes(data[offset + 8..offset + 16].try_into().unwrap());
            (16usize, large)
        } else if size == 0 {
            (8usize, (data.len() - offset) as u64)
        } else {
            (8usize, size)
        };
        boxes.push(format!("{kind}@{offset}:{size}"));
        if kind == "moov" {
            moov = Some((offset, size as usize));
        }
        if kind == "mdat" {
            mdat = Some((offset, size as usize));
        }
        if size < header as u64 {
            break;
        }
        offset += size as usize;
    }

    let parsed = {
        let mut cursor = std::io::Cursor::new(data);
        mp4parse::read_mp4(&mut cursor).ok()
    };
    let mut tracks = Vec::new();
    let mut duration_ms = 0u64;
    let mut first_frame_end = -1i64;
    if let Some(context) = parsed {
        for track in &context.tracks {
            let (w, h) = track
                .tkhd
                .as_ref()
                .map(|t| ((t.width >> 16) as u32, (t.height >> 16) as u32))
                .unwrap_or((0, 0));
            let codec = track
                .stsd
                .as_ref()
                .and_then(|stsd| stsd.descriptions.first())
                .map(|entry| match entry {
                    mp4parse::SampleEntry::Video(v) => format!("{:?}", v.codec_type),
                    mp4parse::SampleEntry::Audio(a) => format!("{:?}", a.codec_type),
                    mp4parse::SampleEntry::Unknown => "unknown".to_string(),
                })
                .unwrap_or_else(|| "none".to_string());
            if matches!(track.track_type, mp4parse::TrackType::Video) && duration_ms == 0 {
                duration_ms = match (track.duration, track.timescale) {
                    (Some(duration), Some(timescale)) if timescale.0 > 0 => {
                        duration.0 * 1000 / timescale.0
                    }
                    _ => 0,
                };
            }
            if matches!(track.track_type, mp4parse::TrackType::Video) && first_frame_end < 0 {
                // Offset just past the first coded sample, which is the first
                // key frame for files that start on a sync sample.
                if let (Some(stco), Some(stsz)) = (track.stco.as_ref(), track.stsz.as_ref()) {
                    let first_chunk = stco.offsets.first().copied().unwrap_or(0) as i64;
                    let first_size = stsz
                        .sample_sizes
                        .first()
                        .copied()
                        .unwrap_or(stsz.sample_size) as i64;
                    if first_chunk > 0 {
                        first_frame_end = first_chunk + first_size;
                    }
                }
            }
            let sync = track
                .stss
                .as_ref()
                .map(|stss| stss.samples.iter().take(3).map(|s| *s as i64).collect::<Vec<_>>())
                .unwrap_or_default();
            tracks.push(format!(
                "{{\"type\":\"{:?}\",\"codec\":\"{}\",\"width\":{},\"height\":{},\"sync_samples\":{:?},\"samples\":{}}}",
                track.track_type,
                codec,
                w,
                h,
                sync,
                track.stsz.as_ref().map_or(0, |s| s.sample_sizes.len())
            ));
        }
    }

    let moov_before_mdat = match (moov, mdat) {
        (Some((mo, _)), Some((md, _))) => mo < md,
        _ => false,
    };
    // Bytes a reader must have before it can hand the first frame to a decoder:
    // the movie box plus the first coded sample.
    let header_and_first_frame = moov.map_or(-1i64, |(_, size)| size as i64) + first_frame_end.max(0);
    println!(
        "{{\"file\":\"{}\",\"bytes_visible\":{},\"file_bytes\":{},\"moov_offset\":{},\"moov_size\":{},\"mdat_offset\":{},\"moov_before_mdat\":{},\"first_frame_end\":{},\"bytes_for_first_frame\":{},\"parsed_tracks\":{},\"duration_ms\":{},\"tracks\":[{}],\"boxes\":\"{}\"}}",
        short(&file),
        data.len(),
        full.len(),
        moov.map_or(-1i64, |(o, _)| o as i64),
        moov.map_or(0, |(_, s)| s as i64),
        mdat.map_or(-1i64, |(o, _)| o as i64),
        moov_before_mdat,
        first_frame_end,
        header_and_first_frame,
        tracks.len(),
        duration_ms,
        tracks.join(","),
        boxes.join(",")
    );
    0
}

fn short(path: &str) -> String {
    Path::new(path)
        .file_name()
        .map(|name| name.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string())
}

#[allow(dead_code)]
fn sink(bytes: &[u8]) {
    let mut out = std::io::sink();
    let _ = out.write_all(bytes);
}
