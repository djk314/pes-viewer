//! PES export for versions 1 to 9, plus version detection for import.
//!
//! Layout follows libpes, Embroidermodder (libembroidery), and pyembroidery:
//!   "#PESxxxx" | u32 absolute PEC offset | PES header + CEmbOne/CSewSeg (+ Order Data) | PEC block (+ Addendum)
//!
//! * PES v1 (#PES0001) and PES v4 (#PES0040) emit `CEmbOne` + `CSewSeg` blocks using 1-based PEC thread indices.
//! * PES v5 (#PES0050) and PES v6 (#PES0060) emit the full header thread table, `CEmbOne` + `CSewSeg` blocks
//!   using 0-based header thread indices, v6 group order data, and the post-PEC addendum required by
//!   commercial software such as DRAWings 12 and Brother PE-Design.
//! * PES v2/v3 emit their header + `0x0000 0x0000` terminator followed by the PEC block.
//! * PES v7/v8/v9 write their signature with the v6 layout (suitable for Brother machines; for DRAWings 12 /
//!   PE-Design editing, PES v1 or PES v6 is recommended).
//!
//! Import reads the PEC block offset at byte 8 (`parse_pes` in main.rs), with 24-bit thumbnail offset support.

use crate::optimize::{self, OptimizeOptions, Report};
use crate::{
    build_design, encode_pec_stitches, merge_layers_data, render_1bit_thumbnail, thread_rgb,
    EmbroideryLayer, Stitch, StitchKind, PEC_HEADER_LEN,
};
use std::fs;
use std::path::Path;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum PesVersion {
    V1,
    V2,
    V3,
    V4,
    V5,
    V6,
    V7,
    V8,
    V9,
}

impl PesVersion {
    pub const ALL: [PesVersion; 9] = [
        PesVersion::V1,
        PesVersion::V2,
        PesVersion::V3,
        PesVersion::V4,
        PesVersion::V5,
        PesVersion::V6,
        PesVersion::V7,
        PesVersion::V8,
        PesVersion::V9,
    ];

    pub fn number(self) -> u8 {
        self as u8 + 1
    }

    pub fn magic(self) -> &'static [u8; 8] {
        match self {
            PesVersion::V1 => b"#PES0001",
            PesVersion::V2 => b"#PES0020",
            PesVersion::V3 => b"#PES0030",
            PesVersion::V4 => b"#PES0040",
            PesVersion::V5 => b"#PES0050",
            PesVersion::V6 => b"#PES0060",
            PesVersion::V7 => b"#PES0070",
            PesVersion::V8 => b"#PES0080",
            PesVersion::V9 => b"#PES0090",
        }
    }

    pub fn label(self) -> String {
        let m = std::str::from_utf8(self.magic()).unwrap_or("");
        let note = match self {
            PesVersion::V1 => " (DRAWings / universal)",
            PesVersion::V6 => " (DRAWings / PE-Design)",
            v if v.number() >= 7 => ", v6 layout",
            _ => "",
        };
        format!("PES v{} ({m}{note})", self.number())
    }
}

/// Returns e.g. "#PES0060" for display, or None if the data is not a PES file.
pub fn detect_version(data: &[u8]) -> Option<String> {
    if data.len() < 12 || &data[0..4] != b"#PES" || !data[4..8].iter().all(u8::is_ascii_digit) {
        return None;
    }
    Some(String::from_utf8_lossy(&data[0..8]).into_owned())
}

/// Writes the merged layers. With `opt`, stitches are first optimized for the PR680W and the
/// optimization report is returned.
pub fn export_pes(
    layers: &[EmbroideryLayer],
    path: &Path,
    ver: PesVersion,
    opt: Option<&OptimizeOptions>,
) -> Result<Option<Report>, String> {
    let (stitches, palette) = merge_layers_data(layers)?;
    let (stitches, palette, report) = match opt {
        Some(o) => {
            let (s, p, r) = optimize::optimize(&stitches, &palette, o);
            (s, p, Some(r))
        }
        None => (stitches, palette, None),
    };
    let name = path
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default();
    let bytes = build_pes(&stitches, &palette, ver, &name)?;
    fs::write(path, bytes).map_err(|e| e.to_string())?;
    Ok(report)
}

// ---------------------------------------------------------------------------

const PEC_THREAD_NAMES: [&str; 64] = [
    "Prussian Blue",
    "Blue",
    "Teal Green",
    "Cornflower Blue",
    "Red",
    "Reddish Brown",
    "Magenta",
    "Light Lilac",
    "Lilac",
    "Mint Green",
    "Deep Gold",
    "Orange",
    "Yellow",
    "Lime Green",
    "Brass",
    "Silver",
    "Russet Brown",
    "Cream Brown",
    "Pewter",
    "Black",
    "Ultramarine",
    "Royal Purple",
    "Dark Gray",
    "Dark Brown",
    "Deep Rose",
    "Light Brown",
    "Salmon Pink",
    "Vermilion",
    "White",
    "Violet",
    "Seacrest",
    "Sky Blue",
    "Pumpkin",
    "Cream Yellow",
    "Khaki",
    "Clay Brown",
    "Leaf Green",
    "Peacock Blue",
    "Gray",
    "Warm Gray",
    "Dark Olive",
    "Flesh Pink",
    "Pink",
    "Deep Green",
    "Lavender",
    "Wisteria Violet",
    "Beige",
    "Carmine",
    "Amber Red",
    "Olive Green",
    "Dark Fuchsia",
    "Tangerine",
    "Light Blue",
    "Emerald Green",
    "Purple",
    "Moss Green",
    "Flesh Pink",
    "Harvest Gold",
    "Electric Blue",
    "Lemon Yellow",
    "Fresh Green",
    "Orange",
    "Cream Yellow",
    "Applique",
];

fn pec_thread_name(pec_index: u8) -> &'static str {
    pec_index
        .checked_sub(1)
        .and_then(|i| PEC_THREAD_NAMES.get(i as usize))
        .copied()
        .unwrap_or("Thread")
}

struct W(Vec<u8>);

impl W {
    fn u8(&mut self, v: u8) {
        self.0.push(v);
    }
    fn i16(&mut self, v: i16) {
        self.0.extend_from_slice(&v.to_le_bytes());
    }
    fn u16(&mut self, v: u16) {
        self.0.extend_from_slice(&v.to_le_bytes());
    }
    fn u24(&mut self, v: u32) {
        self.0.push((v & 0xFF) as u8);
        self.0.push(((v >> 8) & 0xFF) as u8);
        self.0.push(((v >> 16) & 0xFF) as u8);
    }
    fn u32(&mut self, v: u32) {
        self.0.extend_from_slice(&v.to_le_bytes());
    }
    fn f32(&mut self, v: f32) {
        self.0.extend_from_slice(&v.to_le_bytes());
    }
    fn raw(&mut self, b: &[u8]) {
        self.0.extend_from_slice(b);
    }
    /// u8 length + ASCII bytes (non ASCII replaced, max 255 bytes).
    fn str8(&mut self, s: &str) {
        let clean: Vec<u8> = s
            .bytes()
            .map(|b| if b.is_ascii() && b >= 0x20 { b } else { b'_' })
            .take(255)
            .collect();
        self.u8(clean.len() as u8);
        self.raw(&clean);
    }
    /// u16 length + ASCII bytes.
    fn str16(&mut self, s: &str) {
        let clean: Vec<u8> = s
            .bytes()
            .map(|b| if b.is_ascii() && b >= 0x20 { b } else { b'_' })
            .take(u16::MAX as usize)
            .collect();
        self.u16(clean.len() as u16);
        self.raw(&clean);
    }
}

const HOOP_W_MM: u16 = 130;
const HOOP_H_MM: u16 = 180;
const HOOP_W_TENTH_MM: f32 = 1300.0;
const HOOP_H_TENTH_MM: f32 = 1800.0;
const MAX_SEWSEG_POINTS: usize = 65000;

fn hoop(w: &mut W) {
    w.u16(HOOP_W_MM);
    w.u16(HOOP_H_MM);
}

/// The nine u16 fields shared by v2 and v3 (rotation, colours, grid flags...).
fn page_fields_v2_v3(w: &mut W) {
    for v in [0u16, 7, 19, 0, 1, 0, 100, 0, 0] {
        w.u16(v);
    }
}

fn descriptions(w: &mut W, name: &str) {
    w.str8(name); // design
    w.str8(""); // category
    w.str8(""); // author
    w.str8(""); // keywords
    w.str8(""); // comments
}

fn colour_list(w: &mut W, palette: &[u8]) {
    w.u16(palette.len() as u16);
    for &idx in palette {
        let rgb = thread_rgb(idx);
        w.str8(&idx.to_string());
        w.u8(rgb[0]);
        w.u8(rgb[1]);
        w.u8(rgb[2]);
        w.u8(0);
        w.u32(0x0A); // custom colour (PEC index)
        w.str8(pec_thread_name(idx));
        w.str8("Brother");
        w.str8("Brother");
    }
}

fn tail_v5_v6(w: &mut W, palette: &[u8], object_count: u16) {
    w.u8(0); // "from image" path length
    for v in [1.0f32, 0.0, 0.0, 1.0, 0.0, 0.0] {
        w.f32(v); // identity affine transform
    }
    w.u16(0); // programmable fill patterns
    w.u16(0); // motifs
    w.u16(0); // feather patterns
    colour_list(w, palette);
    w.u16(object_count);
}

struct SewSegSegment {
    is_jump: bool,
    block: usize,
    color_code: u16,
    points: Vec<(i16, i16)>,
}

fn build_cembone_csewseg(
    w: &mut W,
    stitches: &[Stitch],
    palette: &[u8],
    use_pec_color_indices: bool,
) -> Result<usize, String> {
    if stitches.is_empty() || palette.is_empty() {
        w.u16(0x0000);
        w.u16(0x0000);
        return Ok(0);
    }

    let (mut min_x, mut min_y) = (i32::MAX, i32::MAX);
    let (mut max_x, mut max_y) = (i32::MIN, i32::MIN);
    for s in stitches {
        min_x = min_x.min(s.x);
        min_y = min_y.min(s.y);
        max_x = max_x.max(s.x);
        max_y = max_y.max(s.y);
    }
    let width = (max_x - min_x).max(0);
    let height = (max_y - min_y).max(0);
    if width > i16::MAX as i32 || height > i16::MAX as i32 {
        return Err("design is larger than 3276 mm; PES cannot store it".into());
    }

    let adjust_x = min_x;
    let adjust_y = max_y;
    let to_seg = |x: i32, y: i32| -> (i16, i16) {
        (
            (x - adjust_x).clamp(i16::MIN as i32, i16::MAX as i32) as i16,
            (y - adjust_y).clamp(i16::MIN as i32, i16::MAX as i32) as i16,
        )
    };

    let mut segments: Vec<SewSegSegment> = Vec::new();
    let mut cur_x = min_x;
    let mut cur_y = min_y;
    let mut i = 0usize;

    while i < stitches.len() {
        let block = stitches[i].block.min(palette.len() - 1);
        let kind = stitches[i].kind;
        let color_code = if use_pec_color_indices {
            palette[block] as u16
        } else {
            block as u16
        };

        let mut j = i + 1;
        while j < stitches.len()
            && stitches[j].block.min(palette.len() - 1) == block
            && stitches[j].kind == kind
        {
            j += 1;
        }

        if kind == StitchKind::Jump {
            let last = stitches[j - 1];
            segments.push(SewSegSegment {
                is_jump: true,
                block,
                color_code,
                points: vec![to_seg(cur_x, cur_y), to_seg(last.x, last.y)],
            });
            cur_x = last.x;
            cur_y = last.y;
        } else {
            let pts: Vec<(i16, i16)> = stitches[i..j].iter().map(|s| to_seg(s.x, s.y)).collect();
            let last = stitches[j - 1];
            cur_x = last.x;
            cur_y = last.y;
            for chunk in pts.chunks(MAX_SEWSEG_POINTS) {
                segments.push(SewSegSegment {
                    is_jump: false,
                    block,
                    color_code,
                    points: chunk.to_vec(),
                });
            }
        }
        i = j;
    }

    if segments.len() > u16::MAX as usize {
        return Err("design exceeds maximum CSewSeg segment count (65535)".into());
    }

    let mut colorlog: Vec<(u16, u16)> = Vec::new();
    let mut prev_block: Option<usize> = None;
    for (sec_idx, seg) in segments.iter().enumerate() {
        if prev_block != Some(seg.block) {
            colorlog.push((sec_idx as u16, seg.color_code));
            prev_block = Some(seg.block);
        }
    }

    // Object start control code
    w.u16(0xFFFF);
    w.u16(0x0000);

    // CEmbOne header
    w.str16("CEmbOne");
    for _ in 0..8 {
        w.u16(0); // bounding box extents (recomputed by host software from CSewSeg)
    }
    let trans_x = 350.0 + HOOP_W_TENTH_MM * 0.5 - (width as f32) * 0.5;
    let trans_y = 100.0 + HOOP_H_TENTH_MM * 0.5 + (height as f32) * 0.5;
    for v in [1.0f32, 0.0, 0.0, 1.0, trans_x, trans_y] {
        w.f32(v);
    }
    w.u16(1);
    w.i16(0); // translate X
    w.i16(0); // translate Y
    w.u16(width as u16);
    w.u16(height as u16);
    w.raw(&[0u8; 8]);
    w.u16(segments.len() as u16);

    // CEmbOne -> CSewSeg control code
    w.u16(0xFFFF);
    w.u16(0x0000);

    // CSewSeg
    w.str16("CSewSeg");
    for (idx, seg) in segments.iter().enumerate() {
        if idx > 0 {
            w.u16(0x8003); // segment continuation marker
        }
        w.u16(if seg.is_jump { 1 } else { 0 });
        w.u16(seg.color_code);
        w.u16(seg.points.len() as u16);
        for &(px, py) in &seg.points {
            w.i16(px);
            w.i16(py);
        }
    }
    w.u16(colorlog.len() as u16);
    for &(sec_idx, col_code) in &colorlog {
        w.u16(sec_idx);
        w.u16(col_code);
    }

    // End of objects control code
    w.u16(0x0000);
    w.u16(0x0000);

    Ok(colorlog.len())
}

fn write_order_data(w: &mut W, colorlog_len: usize) {
    w.u32(0);
    w.u32(0);
    for idx in 0..colorlog_len {
        w.u32(idx as u32);
        w.u32(0);
    }
}

/// Header + PES object body after the first 12 bytes (signature + PEC offset).
fn pes_header_body(
    ver: PesVersion,
    stitches: &[Stitch],
    palette: &[u8],
    name: &str,
) -> Result<Vec<u8>, String> {
    let mut w = W(Vec::new());
    let obj_count: u16 = if stitches.is_empty() { 0 } else { 1 };
    match ver {
        PesVersion::V1 => {
            w.u16(1); // scale to fit
            w.u16(1); // hoop 130x180
            w.u16(obj_count);
            build_cembone_csewseg(&mut w, stitches, palette, true)?;
        }
        PesVersion::V2 => {
            hoop(&mut w);
            page_fields_v2_v3(&mut w);
            w.u16(0x0000);
            w.u16(0x0000);
        }
        PesVersion::V3 => {
            w.u16(1);
            w.raw(b"01");
            hoop(&mut w);
            page_fields_v2_v3(&mut w);
            w.u16(0x0000);
            w.u16(0x0000);
        }
        PesVersion::V4 => {
            w.u16(1);
            w.raw(b"01");
            descriptions(&mut w, name);
            w.u8(0);
            w.u8(0);
            hoop(&mut w);
            for v in [0u16, 7, 19, 0, 1, 0, 100] {
                w.u16(v); // rotation, bg, fg, grid, axes, snap, interval
            }
            w.u8(1);
            w.raw(&[0; 7]);
            w.u16(obj_count);
            build_cembone_csewseg(&mut w, stitches, palette, true)?;
        }
        PesVersion::V5 => {
            w.u16(1);
            w.raw(b"01");
            descriptions(&mut w, name);
            w.u16(0); // optimize hoop change
            hoop(&mut w);
            for v in [0u16, 7, 19, 0, 1, 0, 100, 1, 0] {
                w.u16(v); // rotation, bg, fg, grid, axes, snap, interval, unknown, optimize entry/exit
            }
            tail_v5_v6(&mut w, palette, obj_count);
            let colorlog_len = build_cembone_csewseg(&mut w, stitches, palette, false)?;
            if obj_count > 0 {
                write_order_data(&mut w, colorlog_len);
            }
        }
        PesVersion::V6 | PesVersion::V7 | PesVersion::V8 | PesVersion::V9 => {
            w.u16(1);
            w.raw(b"02");
            descriptions(&mut w, name);
            w.u16(0); // optimize hoop change
            w.u16(0); // design page is custom
            hoop(&mut w);
            for v in [0u16, 200, 200, 100, 100, 100, 7, 19, 0, 1, 0, 100, 1, 0] {
                w.u16(v); // rotation, design w/h, page w/h, unknown, bg, fg, grid, axes, snap, interval, unknown, optimize
            }
            tail_v5_v6(&mut w, palette, obj_count);
            let colorlog_len = build_cembone_csewseg(&mut w, stitches, palette, false)?;
            if obj_count > 0 {
                write_order_data(&mut w, colorlog_len);
            }
        }
    }
    Ok(w.0)
}

fn write_pes_addendum(out: &mut Vec<u8>, palette: &[u8], trailing_zero: bool) {
    let count_byte = if palette.is_empty() {
        0xFF
    } else {
        (palette.len() - 1) as u8
    };
    out.push(count_byte);
    out.extend_from_slice(palette);
    let written = 1 + palette.len();
    if written < 128 {
        out.resize(out.len() + (128 - written), 0x20);
    }
    for _ in palette {
        out.resize(out.len() + 0x90, 0x00);
    }
    for &idx in palette {
        let rgb = thread_rgb(idx);
        out.extend_from_slice(&rgb);
    }
    if trailing_zero {
        out.extend_from_slice(&[0x00, 0x00]);
    }
}

fn build_pec(stitches: &[Stitch], palette: &[u8], name: &str) -> Result<Vec<u8>, String> {
    let design = build_design(stitches, palette);
    let (mut min_x, mut min_y) = (i32::MAX, i32::MAX);
    let (mut max_x, mut max_y) = (i32::MIN, i32::MIN);
    for s in stitches {
        min_x = min_x.min(s.x);
        min_y = min_y.min(s.y);
        max_x = max_x.max(s.x);
        max_y = max_y.max(s.y);
    }
    let width = (max_x - min_x).max(1);
    let height = (max_y - min_y).max(1);
    if width > i16::MAX as i32 || height > i16::MAX as i32 {
        return Err("design is larger than 3276 mm; PEC cannot store it".into());
    }
    if palette.is_empty() || palette.len() > 255 {
        return Err("PEC supports 1 to 255 colour blocks".into());
    }

    let body = encode_pec_stitches(stitches, min_x, min_y);

    let mut pec = W(Vec::new());
    // --- first 512 bytes ---
    let label: String = name
        .chars()
        .filter(|c| c.is_ascii() && !c.is_control())
        .take(16)
        .collect();
    pec.raw(format!("LA:{label:<16}").as_bytes()); // 19 bytes
    pec.u8(0x0D);
    pec.raw(&[0x20; 11]);
    pec.u8(0x20);
    pec.raw(&[0xFF, 0x00]);
    pec.u8(6); // thumbnail width in bytes
    pec.u8(38); // thumbnail height in pixels
    // Bytes 36..47: twelve 0x20 filler bytes, as in libpes and pyembroidery.
    pec.raw(&[0x20; 12]);
    pec.u8((palette.len() - 1) as u8);
    pec.raw(palette);
    pec.0.resize(PEC_HEADER_LEN, 0x20);

    // --- second part, 20 bytes ---
    // Bytes 514..516 store a 24-bit little-endian offset to the thumbnails, followed by 0x31 0xFF 0xF0.
    let thumb_offset = 20 + body.len();
    if thumb_offset > 0xFF_FFFF {
        return Err("stitch data exceeds 16 MiB PEC limit".into());
    }
    pec.u16(0x0000);
    pec.u24(thumb_offset as u32);
    pec.u8(0x31);
    pec.u8(0xFF);
    pec.u8(0xF0);
    pec.u16(width as u16);
    pec.u16(height as u16);
    pec.u16(0x01E0);
    pec.u16(0x01B0);
    pec.u16(0x0000);
    pec.u16(0x0000);

    pec.raw(&body);

    // --- thumbnails: one overall + one per colour block ---
    pec.raw(&render_1bit_thumbnail(&design, None, stitches));
    for b in 0..palette.len() {
        pec.raw(&render_1bit_thumbnail(&design, Some(b), stitches));
    }
    Ok(pec.0)
}

pub fn build_pes(
    stitches: &[Stitch],
    palette: &[u8],
    ver: PesVersion,
    name: &str,
) -> Result<Vec<u8>, String> {
    let pec = build_pec(stitches, palette, name)?;
    let body = pes_header_body(ver, stitches, palette, name)?;
    let pec_offset = (12 + body.len()) as u32;

    let mut out = Vec::with_capacity(pec_offset as usize + pec.len() + 512);
    out.extend_from_slice(ver.magic());
    out.extend_from_slice(&pec_offset.to_le_bytes());
    out.extend_from_slice(&body);
    out.extend_from_slice(&pec);

    match ver {
        PesVersion::V5 => write_pes_addendum(&mut out, palette, false),
        PesVersion::V6 | PesVersion::V7 | PesVersion::V8 | PesVersion::V9 => {
            write_pes_addendum(&mut out, palette, true);
        }
        _ => {}
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{parse_pes, StitchKind};

    fn sample() -> (Vec<Stitch>, Vec<u8>) {
        let mk = |x, y, kind, block| Stitch { x, y, kind, block };
        let s = vec![
            mk(100, 100, StitchKind::Jump, 0),
            mk(130, 100, StitchKind::Stitch, 0),
            mk(130, 160, StitchKind::Stitch, 0),
            mk(400, 400, StitchKind::Jump, 1),
            mk(420, 380, StitchKind::Stitch, 1),
            mk(380, 380, StitchKind::Stitch, 1),
        ];
        (s, vec![20, 5])
    }

    #[test]
    fn every_version_round_trips_through_the_reader() {
        let (st, pal) = sample();
        for v in PesVersion::ALL {
            let bytes = build_pes(&st, &pal, v, "TEST").unwrap();
            assert_eq!(&bytes[0..8], v.magic());
            assert_eq!(
                detect_version(&bytes).as_deref(),
                Some(std::str::from_utf8(v.magic()).unwrap())
            );
            let (back, bpal) = parse_pes(&bytes).unwrap_or_else(|e| panic!("{}: {e}", v.label()));
            assert_eq!(bpal, pal, "{}", v.label());
            assert_eq!(back.len(), st.len(), "{}", v.label());
            for (a, b) in back.windows(2).zip(st.windows(2)) {
                assert_eq!(a[1].x - a[0].x, b[1].x - b[0].x);
                assert_eq!(a[1].y - a[0].y, b[1].y - b[0].y);
                assert_eq!(a[1].kind, b[1].kind);
                assert_eq!(a[1].block, b[1].block);
            }
        }
    }

    #[test]
    fn pec_offset_points_at_label() {
        let (st, pal) = sample();
        for v in PesVersion::ALL {
            let bytes = build_pes(&st, &pal, v, "TEST").unwrap();
            let off = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
            assert_eq!(&bytes[off..off + 3], b"LA:", "{}", v.label());
        }
    }

    #[test]
    fn object_versions_contain_cembone_and_csewseg() {
        let (st, pal) = sample();
        for v in [
            PesVersion::V1,
            PesVersion::V4,
            PesVersion::V5,
            PesVersion::V6,
        ] {
            let bytes = build_pes(&st, &pal, v, "DRAWINGS_TEST").unwrap();
            let off = u32::from_le_bytes(bytes[8..12].try_into().unwrap()) as usize;
            let header = &bytes[12..off];
            assert!(
                header.windows(7).any(|w| w == b"CEmbOne"),
                "{} missing CEmbOne",
                v.label()
            );
            assert!(
                header.windows(7).any(|w| w == b"CSewSeg"),
                "{} missing CSewSeg",
                v.label()
            );
        }
    }

    #[test]
    fn large_jumps_round_trip_cleanly() {
        let mk = |x, y, kind, block| Stitch { x, y, kind, block };
        let st = vec![
            mk(0, 0, StitchKind::Jump, 0),
            mk(20, 0, StitchKind::Stitch, 0),
            mk(5000, 3200, StitchKind::Jump, 1),
            mk(5020, 3220, StitchKind::Stitch, 1),
        ];
        let pal = vec![20, 5];
        let bytes = build_pes(&st, &pal, PesVersion::V6, "LONG_JUMP").unwrap();
        let (back, bpal) = parse_pes(&bytes).unwrap();
        assert_eq!(bpal, pal);
        assert_eq!(back.last().unwrap().x - back[0].x, 5020);
        assert_eq!(back.last().unwrap().y - back[0].y, 3220);
    }
}
