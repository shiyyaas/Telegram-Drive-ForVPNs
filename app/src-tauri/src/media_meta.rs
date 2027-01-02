//! Upload metadata: a small JPEG thumbnail plus the document attributes that
//! make an upload identifiable inside Telegram.
//!
//! Uploads stay documents (`force_file`), so the original bytes are untouched;
//! a thumbnail only saves a round trip when the gallery is browsed later, and the
//! attributes let Telegram show dimensions and duration instead of a bare file.

use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use grammers_tl_types as tl;
use image::codecs::jpeg::JpegEncoder;
use image::imageops::FilterType;

/// Longest edge of the generated thumbnail, in pixels.
pub const THUMB_MAX_EDGE: u32 = 320;
/// JPEG quality for the thumbnail. Telegram re-compresses at display size, so a
/// high value only costs bytes.
pub const THUMB_QUALITY: u8 = 75;
/// Images above this size are not decoded; the cost outweighs the benefit and
/// the user is waiting for the upload to start.
pub const MAX_PROBE_BYTES: u64 = 64 * 1024 * 1024;
/// Pixels above this count are refused before decoding. The compressed-size cap
/// alone cannot stop a decompression bomb: a small PNG can declare huge
/// dimensions, and a full decode would allocate width × height × 4 bytes.
pub const MAX_PROBE_PIXELS: u64 = 80_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaKind {
    Image,
    Video,
    Audio,
    Other,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct MediaProbe {
    pub thumbnail: Option<Vec<u8>>,
    pub width: Option<u32>,
    pub height: Option<u32>,
    pub duration: Option<f64>,
    pub mime_type: Option<String>,
    pub kind: Option<MediaKind>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Mp4Info {
    pub width: u32,
    pub height: u32,
    pub duration: f64,
}

/// Maps an extension to the MIME type we send with an upload.
pub fn mime_for_extension(extension: &str) -> Option<&'static str> {
    match extension.to_ascii_lowercase().as_str() {
        "jpg" | "jpeg" => Some("image/jpeg"),
        "png" => Some("image/png"),
        "gif" => Some("image/gif"),
        "webp" => Some("image/webp"),
        "heic" | "heif" => Some("image/heic"),
        "mp4" | "m4v" => Some("video/mp4"),
        "mov" => Some("video/quicktime"),
        "webm" => Some("video/webm"),
        "mkv" => Some("video/x-matroska"),
        "mp3" => Some("audio/mpeg"),
        "m4a" => Some("audio/mp4"),
        "flac" => Some("audio/flac"),
        "wav" => Some("audio/wav"),
        "ogg" | "opus" => Some("audio/ogg"),
        "pdf" => Some("application/pdf"),
        "zip" => Some("application/zip"),
        "txt" => Some("text/plain"),
        _ => None,
    }
}

/// Formats this build can actually decode. `image` is compiled with JPEG and PNG
/// only, so GIF, WebP and HEIC keep their display kind but are not probed: asking
/// the decoder for them would waste time and always fail.
pub fn is_decodable_image(extension: &str) -> bool {
    matches!(extension.to_ascii_lowercase().as_str(), "jpg" | "jpeg" | "png")
}

pub fn kind_for_extension(extension: &str) -> MediaKind {
    match mime_for_extension(extension) {
        Some(mime) if mime.starts_with("image/") => MediaKind::Image,
        Some(mime) if mime.starts_with("video/") => MediaKind::Video,
        Some(mime) if mime.starts_with("audio/") => MediaKind::Audio,
        _ => MediaKind::Other,
    }
}

/// Reads width × height from the image header without decoding pixel data.
pub fn declared_pixels(bytes: &[u8]) -> Option<u64> {
    let reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let (width, height) = reader.into_dimensions().ok()?;
    Some(width as u64 * height as u64)
}

/// Reads the EXIF orientation tag without decoding the image.
///
/// Returns 1 (normal) when there is no EXIF block or the tag is unreadable.
pub fn exif_orientation(bytes: &[u8]) -> u16 {
    let mut cursor = std::io::Cursor::new(bytes);
    let exif = match exif::Reader::new().read_from_container(&mut cursor) {
        Ok(exif) => exif,
        Err(_) => return 1,
    };
    exif.get_field(exif::Tag::Orientation, exif::In::PRIMARY)
        .and_then(|field| field.value.get_uint(0))
        .map(|value| value as u16)
        .filter(|value| (1..=8).contains(value))
        .unwrap_or(1)
}

/// Builds a JPEG thumbnail no larger than `max_edge` on the longest side and
/// applies the EXIF orientation so portrait photos are not shown rotated.
///
/// Returns the encoded thumbnail and the display dimensions (after rotation).
pub fn thumbnail_from_image_bytes(
    bytes: &[u8],
    max_edge: u32,
    quality: u8,
) -> Result<(Vec<u8>, u32, u32), String> {
    let declared = declared_pixels(bytes)
        .ok_or_else(|| "Cannot read image dimensions".to_string())?;
    if declared as u64 > MAX_PROBE_PIXELS {
        return Err(format!(
            "Image declares {} pixels, above the {} pixel probe limit",
            declared, MAX_PROBE_PIXELS
        ));
    }

    let decoded = image::load_from_memory(bytes).map_err(|e| format!("Cannot decode image: {}", e))?;
    let oriented = apply_orientation(decoded, exif_orientation(bytes));

    let (width, height) = (oriented.width(), oriented.height());
    if width == 0 || height == 0 {
        return Err("Image has no pixels".to_string());
    }
    let scale = (max_edge as f32 / width.max(height) as f32).min(1.0);
    let target_w = ((width as f32 * scale).round() as u32).max(1);
    let target_h = ((height as f32 * scale).round() as u32).max(1);
    let resized = oriented.resize_exact(target_w, target_h, FilterType::Triangle);

    let mut out = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut out, quality);
    encoder
        .encode_image(&resized)
        .map_err(|e| format!("Cannot encode thumbnail: {}", e))?;
    Ok((out, width, height))
}

fn apply_orientation(image: image::DynamicImage, orientation: u16) -> image::DynamicImage {
    match orientation {
        2 => image.fliph(),
        3 => image.rotate180(),
        4 => image.flipv(),
        5 => image.rotate90().fliph(),
        6 => image.rotate90(),
        7 => image.rotate270().fliph(),
        8 => image.rotate270(),
        _ => image,
    }
}

/// Reads duration and display size from an MP4/MOV file.
///
/// Walks the box tree rather than loading the file: `moov` may sit at either end,
/// and video files are far larger than we are willing to buffer.
pub fn mp4_info<R: Read + Seek>(reader: &mut R) -> Option<Mp4Info> {
    let mut timescale = None;
    let mut duration_units = None;
    let mut dimensions = None;
    walk_boxes(reader, 0, u64::MAX, 0, &mut timescale, &mut duration_units, &mut dimensions)?;

    let timescale = timescale?;
    let width = dimensions?.0;
    let height = dimensions?.1;
    if width == 0 || height == 0 {
        return None;
    }
    let duration = match (duration_units, timescale) {
        (Some(units), scale) if scale > 0 => units as f64 / scale as f64,
        _ => 0.0,
    };
    Some(Mp4Info { width, height, duration })
}

fn walk_boxes<R: Read + Seek>(
    reader: &mut R,
    depth: u32,
    end: u64,
    _unused: u8,
    timescale: &mut Option<u32>,
    duration_units: &mut Option<u64>,
    dimensions: &mut Option<(u32, u32)>,
) -> Option<()> {
    if depth > 6 {
        return None;
    }
    loop {
        let position = reader.stream_position().ok()?;
        if position + 8 > end {
            return Some(());
        }
        let mut header = [0u8; 8];
        if reader.read_exact(&mut header).is_err() {
            // Trailing bytes that are not a full box header mean end of data.
            return Some(());
        }
        let size = u32::from_be_bytes([header[0], header[1], header[2], header[3]]) as u64;
        let name = [header[4], header[5], header[6], header[7]];
        let box_size = match size {
            0 => end.saturating_sub(position),
            1 => {
                let mut large = [0u8; 8];
                reader.read_exact(&mut large).ok()?;
                u64::from_be_bytes(large)
            }
            other => other,
        };
        if box_size < 8 {
            return None;
        }
        let box_end = (position + box_size).min(end);

        match &name {
            b"moov" | b"trak" | b"mdia" => {
                // A malformed child inside a valid container must not discard what
                // the container already told us.
                let _ = walk_boxes(reader, depth + 1, box_end, 0, timescale, duration_units, dimensions);
            }
            b"mvhd" => {
                let mut payload = vec![0u8; 32];
                let read = read_up_to(reader, &mut payload);
                if let Some((scale, units)) = parse_mvhd(&payload[..read]) {
                    *timescale = Some(scale);
                    *duration_units = Some(units);
                }
            }
            b"tkhd" => {
                let mut payload = vec![0u8; 92];
                let read = read_up_to(reader, &mut payload);
                // Audio tracks carry 0×0. Keep the largest area seen so a video
                // track followed by an audio track still reports real dimensions.
                if let Some((w, h)) = parse_tkhd(&payload[..read]) {
                    if w > 0 && h > 0 {
                        let area = w as u64 * h as u64;
                        let current = dimensions.map(|(cw, ch)| cw as u64 * ch as u64).unwrap_or(0);
                        if area > current {
                            *dimensions = Some((w, h));
                        }
                    }
                }
            }
            _ => {}
        }

        reader.seek(SeekFrom::Start(box_end)).ok()?;
        if box_end >= end {
            return Some(());
        }
    }
}

fn read_up_to<R: Read>(reader: &mut R, buffer: &mut [u8]) -> usize {
    let mut filled = 0;
    while filled < buffer.len() {
        match reader.read(&mut buffer[filled..]) {
            Ok(0) => break,
            Ok(n) => filled += n,
            Err(_) => break,
        }
    }
    filled
}

/// `mvhd` carries a version byte, then either 32-bit or 64-bit time fields.
fn parse_mvhd(payload: &[u8]) -> Option<(u32, u64)> {
    let version = *payload.first()?;
    match version {
        1 => {
            if payload.len() < 32 {
                return None;
            }
            let timescale = u32::from_be_bytes(payload[20..24].try_into().ok()?);
            let duration = u64::from_be_bytes(payload[24..32].try_into().ok()?);
            Some((timescale, duration))
        }
        _ => {
            if payload.len() < 20 {
                return None;
            }
            let timescale = u32::from_be_bytes(payload[12..16].try_into().ok()?);
            let duration = u32::from_be_bytes(payload[16..20].try_into().ok()?) as u64;
            Some((timescale, duration))
        }
    }
}

/// `tkhd` stores width and height as 16.16 fixed-point at the end of the box.
fn parse_tkhd(payload: &[u8]) -> Option<(u32, u32)> {
    let version = *payload.first()?;
    let offset = if version == 1 { 88 } else { 76 };
    if payload.len() < offset + 8 {
        return None;
    }
    let width = u32::from_be_bytes(payload[offset..offset + 4].try_into().ok()?) >> 16;
    let height = u32::from_be_bytes(payload[offset + 4..offset + 8].try_into().ok()?) >> 16;
    Some((width, height))
}

/// Probes a file before upload. Never fails: a probe that cannot read the file is
/// simply reported as "no metadata", because the upload itself must still work.
pub fn probe_file(path: &Path) -> MediaProbe {
    let extension = path
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase();
    let kind = kind_for_extension(&extension);
    let mime_type = mime_for_extension(&extension).map(|m| m.to_string());
    let mut probe = MediaProbe {
        kind: Some(kind),
        mime_type,
        ..Default::default()
    };

    let metadata = match std::fs::metadata(path) {
        Ok(metadata) => metadata,
        Err(_) => return probe,
    };

    if kind == MediaKind::Image && !is_decodable_image(&extension) {
        log::debug!(
            "No thumbnail for {}: this build decodes JPEG and PNG only",
            path.display()
        );
        probe.kind = Some(MediaKind::Other);
        return probe;
    }

    match kind {
        MediaKind::Image => {
            if metadata.len() > MAX_PROBE_BYTES {
                log::info!(
                    "Skipping thumbnail for {}: {} bytes exceeds the probe limit",
                    path.display(),
                    metadata.len()
                );
                return probe;
            }
            let bytes = match std::fs::read(path) {
                Ok(bytes) => bytes,
                Err(e) => {
                    log::warn!("Cannot read {} for probing: {}", path.display(), e);
                    return probe;
                }
            };
            match thumbnail_from_image_bytes(&bytes, THUMB_MAX_EDGE, THUMB_QUALITY) {
                Ok((thumbnail, width, height)) => {
                    probe.thumbnail = Some(thumbnail);
                    probe.width = Some(width);
                    probe.height = Some(height);
                }
                Err(e) => log::warn!("No thumbnail for {}: {}", path.display(), e),
            }
        }
        MediaKind::Video => {
            if let Ok(file) = File::open(path) {
                let mut reader = BufReader::new(file);
                if let Some(info) = mp4_info(&mut reader) {
                    probe.width = Some(info.width);
                    probe.height = Some(info.height);
                    probe.duration = Some(info.duration);
                }
            }
        }
        _ => {}
    }
    probe
}

/// Document attributes for an upload: always the file name, plus whatever the
/// probe learned.
pub fn document_attributes(name: &str, probe: &MediaProbe) -> Vec<tl::enums::DocumentAttribute> {
    let mut attributes = vec![tl::enums::DocumentAttribute::Filename(tl::types::DocumentAttributeFilename {
        file_name: name.to_string(),
    })];

    match probe.kind {
        // Without real dimensions and duration the attribute would be a lie;
        // WebM, MKV and unreadable MP4 files stay plain documents.
        Some(MediaKind::Video)
            if probe.width.unwrap_or(0) > 0
                && probe.height.unwrap_or(0) > 0
                && probe.duration.unwrap_or(0.0) > 0.0 =>
        {
            attributes.push(tl::enums::DocumentAttribute::Video(
                tl::types::DocumentAttributeVideo {
                    round_message: false,
                    supports_streaming: true,
                    nosound: false,
                    duration: probe.duration.unwrap_or(0.0),
                    w: probe.width.unwrap_or(0) as i32,
                    h: probe.height.unwrap_or(0) as i32,
                    preload_prefix_size: None,
                    video_start_ts: None,
                    video_codec: None,
                },
            ))
        }
        Some(MediaKind::Image) => {
            if let (Some(width), Some(height)) = (probe.width, probe.height) {
                attributes.push(tl::enums::DocumentAttribute::ImageSize(
                    tl::types::DocumentAttributeImageSize {
                        w: width as i32,
                        h: height as i32,
                    },
                ));
            }
        }
        _ => {}
    }
    attributes
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::ImageEncoder;

    fn tiny_jpeg(width: u32, height: u32) -> Vec<u8> {
        let image = image::RgbImage::from_fn(width, height, |x, y| {
            image::Rgb([(x % 255) as u8, (y % 255) as u8, 128])
        });
        let mut out = Vec::new();
        let mut encoder = JpegEncoder::new_with_quality(&mut out, 90);
        encoder.encode_image(&image).unwrap();
        out
    }

    /// Minimal MP4 with `mvhd` (version 0) and one `tkhd` carrying 1920x1080.
    fn synthetic_mp4() -> Vec<u8> {
        fn boxed(name: &[u8; 4], payload: &[u8]) -> Vec<u8> {
            let mut out = Vec::new();
            out.extend_from_slice(&((payload.len() + 8) as u32).to_be_bytes());
            out.extend_from_slice(name);
            out.extend_from_slice(payload);
            out
        }

        let mut mvhd = vec![0u8; 20];
        mvhd[0] = 0; // version 0
        mvhd[12..16].copy_from_slice(&1000u32.to_be_bytes()); // timescale
        mvhd[16..20].copy_from_slice(&5000u32.to_be_bytes()); // duration

        let mut tkhd = vec![0u8; 84];
        tkhd[0] = 0; // version 0
        let width = (1920u32 << 16).to_be_bytes();
        let height = (1080u32 << 16).to_be_bytes();
        tkhd[76..80].copy_from_slice(&width);
        tkhd[80..84].copy_from_slice(&height);

        let mut trak = boxed(b"tkhd", &tkhd);
        trak = boxed(b"trak", &trak);

        let mut moov = boxed(b"mvhd", &mvhd);
        moov.extend_from_slice(&trak);

        let mut file = boxed(b"ftyp", b"isom\x00\x00\x02\x00isom");
        file.extend_from_slice(&boxed(b"moov", &moov));
        file.extend_from_slice(&boxed(b"mdat", &[0u8; 16]));
        file
    }

    #[test]
    fn thumbnail_is_bounded_and_keeps_aspect_ratio() {
        let bytes = tiny_jpeg(640, 320);
        let (thumb, width, height) = thumbnail_from_image_bytes(&bytes, THUMB_MAX_EDGE, THUMB_QUALITY).unwrap();

        assert_eq!((width, height), (640, 320));
        let decoded = image::load_from_memory(&thumb).unwrap();
        assert!(decoded.width() <= THUMB_MAX_EDGE && decoded.height() <= THUMB_MAX_EDGE);
        assert_eq!(decoded.width(), THUMB_MAX_EDGE);
        assert_eq!(decoded.height(), THUMB_MAX_EDGE / 2);
        assert!(thumb.len() < 40_000, "thumbnail should stay small, got {}", thumb.len());
    }

    #[test]
    fn small_images_are_not_upscaled() {
        let bytes = tiny_jpeg(64, 48);
        let (thumb, _, _) = thumbnail_from_image_bytes(&bytes, THUMB_MAX_EDGE, THUMB_QUALITY).unwrap();
        let decoded = image::load_from_memory(&thumb).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (64, 48));
    }

    #[test]
    fn broken_images_are_reported_not_panicked() {
        assert!(thumbnail_from_image_bytes(b"not an image", THUMB_MAX_EDGE, THUMB_QUALITY).is_err());
    }

    #[test]
    fn orientation_defaults_to_normal() {
        let bytes = tiny_jpeg(10, 10);
        assert_eq!(exif_orientation(&bytes), 1);
        assert_eq!(exif_orientation(b"nonsense"), 1);
    }

    #[test]
    fn mp4_duration_and_dimensions_are_parsed() {
        let file = synthetic_mp4();
        let info = mp4_info(&mut std::io::Cursor::new(file)).expect("synthetic mp4 should parse");
        assert_eq!((info.width, info.height), (1920, 1080));
        assert!((info.duration - 5.0).abs() < 0.001, "duration was {}", info.duration);
    }

    #[test]
    fn non_mp4_data_is_rejected_without_panicking() {
        assert!(mp4_info(&mut std::io::Cursor::new(b"hello world".to_vec())).is_none());
        assert!(mp4_info(&mut std::io::Cursor::new(Vec::<u8>::new())).is_none());
    }

    #[test]
    fn video_attribute_requires_real_metadata() {
        let probe = MediaProbe {
            kind: Some(MediaKind::Video),
            width: Some(0),
            height: Some(0),
            duration: Some(0.0),
            ..Default::default()
        };
        let attributes = document_attributes("clip.webm", &probe);
        assert!(
            !attributes
                .iter()
                .any(|a| matches!(a, tl::enums::DocumentAttribute::Video(_))),
            "unknown video dimensions must not produce a streamable attribute"
        );
    }

    #[test]
    fn audio_track_dimensions_do_not_replace_video_dimensions() {
        fn boxed(name: &[u8; 4], payload: &[u8]) -> Vec<u8> {
            let mut out = Vec::new();
            out.extend_from_slice(&((payload.len() + 8) as u32).to_be_bytes());
            out.extend_from_slice(name);
            out.extend_from_slice(payload);
            out
        }
        fn tkhd(width: u32, height: u32) -> Vec<u8> {
            let mut payload = vec![0u8; 84];
            payload[76..80].copy_from_slice(&(width << 16).to_be_bytes());
            payload[80..84].copy_from_slice(&(height << 16).to_be_bytes());
            boxed(b"tkhd", &payload)
        }

        let mut mvhd = vec![0u8; 20];
        mvhd[12..16].copy_from_slice(&1000u32.to_be_bytes());
        mvhd[16..20].copy_from_slice(&2000u32.to_be_bytes());

        let mut moov = boxed(b"mvhd", &mvhd);
        moov.extend_from_slice(&boxed(b"trak", &tkhd(1280, 720)));
        moov.extend_from_slice(&boxed(b"trak", &tkhd(0, 0)));

        let mut file = boxed(b"ftyp", b"isom");
        file.extend_from_slice(&boxed(b"moov", &moov));

        let info = mp4_info(&mut std::io::Cursor::new(file)).expect("mp4 must parse");
        assert_eq!((info.width, info.height), (1280, 720));
        assert!((info.duration - 2.0).abs() < 0.001);
    }

    #[test]
    fn decompression_bombs_are_refused_before_decoding() {
        fn crc32(bytes: &[u8]) -> u32 {
            let mut crc = 0xffff_ffffu32;
            for byte in bytes {
                crc ^= *byte as u32;
                for _ in 0..8 {
                    let mask = (crc & 1).wrapping_neg();
                    crc = (crc >> 1) ^ (0xedb8_8320 & mask);
                }
            }
            !crc
        }

        // Start from a real encoded PNG so the chunk layout and CRCs are genuine.
        let mut png = tiny_jpeg(64, 48);
        {
            let image = image::RgbImage::from_pixel(64, 48, image::Rgb([10, 20, 30]));
            let mut out = Vec::new();
            image::codecs::png::PngEncoder::new(&mut out)
                .write_image(image.as_raw(), 64, 48, image::ExtendedColorType::Rgb8)
                .unwrap();
            png = out;
        }
        assert_eq!(declared_pixels(&png), Some(64 * 48));

        // Patch the IHDR canvas to 30 000 × 30 000 (900 M pixels) and fix its CRC,
        // so only the pixel-count guard can reject it.
        let ihdr_at = 8 + 4; // signature + length
        assert_eq!(&png[ihdr_at..ihdr_at + 4], b"IHDR");
        png[ihdr_at + 4..ihdr_at + 8].copy_from_slice(&30_000u32.to_be_bytes());
        png[ihdr_at + 8..ihdr_at + 12].copy_from_slice(&30_000u32.to_be_bytes());
        let crc = crc32(&png[ihdr_at..ihdr_at + 4 + 13]);
        png[ihdr_at + 4 + 13..ihdr_at + 4 + 17].copy_from_slice(&crc.to_be_bytes());

        assert_eq!(declared_pixels(&png), Some(900_000_000));
        let error = thumbnail_from_image_bytes(&png, THUMB_MAX_EDGE, THUMB_QUALITY)
            .expect_err("a 900 M pixel image must be refused");
        assert!(error.contains("probe limit"), "unexpected error: {}", error);
    }

    #[test]
    fn unsupported_image_formats_are_not_probed() {
        assert!(is_decodable_image("jpg"));
        assert!(is_decodable_image("PNG"));
        assert!(!is_decodable_image("webp"));
        assert!(!is_decodable_image("heic"));
        // The display kind still says image, so the gallery keeps its icon.
        assert_eq!(kind_for_extension("heic"), MediaKind::Image);
    }

    #[test]
    fn attributes_carry_name_and_type_specific_metadata() {
        let name = "clip.mp4";
        let probe = MediaProbe {
            kind: Some(MediaKind::Video),
            width: Some(1280),
            height: Some(720),
            duration: Some(12.5),
            ..Default::default()
        };
        let attributes = document_attributes(name, &probe);
        assert!(matches!(
            attributes.first(),
            Some(tl::enums::DocumentAttribute::Filename(f)) if f.file_name == name
        ));
        assert!(attributes.iter().any(|a| matches!(
            a,
            tl::enums::DocumentAttribute::Video(v) if v.w == 1280 && v.h == 720 && v.supports_streaming
        )));

        let image_probe = MediaProbe {
            kind: Some(MediaKind::Image),
            width: Some(4000),
            height: Some(3000),
            ..Default::default()
        };
        assert!(document_attributes("photo.jpg", &image_probe)
            .iter()
            .any(|a| matches!(a, tl::enums::DocumentAttribute::ImageSize(s) if s.w == 4000 && s.h == 3000)));
    }

    #[test]
    fn mime_mapping_covers_the_common_types() {
        assert_eq!(mime_for_extension("JPG"), Some("image/jpeg"));
        assert_eq!(mime_for_extension("mp4"), Some("video/mp4"));
        assert_eq!(mime_for_extension("unknown"), None);
        assert_eq!(kind_for_extension("png"), MediaKind::Image);
        assert_eq!(kind_for_extension("bin"), MediaKind::Other);
    }
}
