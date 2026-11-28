//! Writing to the clipboard: text (the recognised text, a pixel's colour) and pictures. A picture goes
//! as two formats at once: CF_DIB (every program reads it) and «PNG» (browsers, Office and editors take
//! it without losing anything).

use crate::i18n::t;

pub fn write_text(text: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        let wide: Vec<u8> = text.encode_utf16().chain(std::iter::once(0)).flat_map(u16::to_le_bytes).collect();
        win::put(&[(win::CF_UNICODETEXT, wide)])
    }
    #[cfg(not(windows))]
    {
        let _ = text;
        Err("Windows only".into())
    }
}

/// Puts a table on the clipboard: tab-separated text (Excel, Notepad) and an HTML table (Word, Google
/// Sheets, mail), both at once.
pub fn write_table(tsv: &str, html: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        let wide: Vec<u8> = tsv.encode_utf16().chain(std::iter::once(0)).flat_map(u16::to_le_bytes).collect();
        let mut cf = crate::table::cf_html(html);
        cf.push(0);
        win::put(&[(win::CF_UNICODETEXT, wide), (win::html_format(), cf)])
    }
    #[cfg(not(windows))]
    {
        let _ = (tsv, html);
        Err("Windows only".into())
    }
}

/// Puts a PNG (bytes of a whole file) on the clipboard.
pub fn write_png(png: &[u8]) -> Result<(), String> {
    let (w, h, rgba) = decode_png(png).ok_or_else(|| t("Картинка не читается", "The picture cannot be read").to_owned())?;
    let dib = dib_bottom_up(w, h, &rgba);
    #[cfg(windows)]
    {
        win::put(&[(win::CF_DIB, dib), (win::png_format(), png.to_vec())])
    }
    #[cfg(not(windows))]
    {
        let _ = dib;
        Err("Windows only".into())
    }
}

/// A PNG of any colour type to 8-bit RGBA.
pub fn decode_png(png: &[u8]) -> Option<(u32, u32, Vec<u8>)> {
    let mut dec = png::Decoder::new(std::io::Cursor::new(png));
    dec.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = dec.read_info().ok()?;
    let mut buf = vec![0; reader.output_buffer_size()];
    let info = reader.next_frame(&mut buf).ok()?;
    let (w, h) = (info.width, info.height);
    let n = (w as usize) * (h as usize);
    let src = &buf[..info.buffer_size()];
    let rgba: Vec<u8> = match info.color_type {
        png::ColorType::Rgba => src.to_vec(),
        png::ColorType::Rgb => src.as_chunks::<3>().0.iter().flat_map(|p| [p[0], p[1], p[2], 255]).collect(),
        png::ColorType::GrayscaleAlpha => src.as_chunks::<2>().0.iter().flat_map(|p| [p[0], p[0], p[0], p[1]]).collect(),
        png::ColorType::Grayscale => src.iter().flat_map(|&g| [g, g, g, 255]).collect(),
        png::ColorType::Indexed => return None,
    };
    (rgba.len() == n * 4).then_some((w, h, rgba))
}

/// BITMAPINFOHEADER + 32-bit BGRA rows from the bottom up: the layout every program reads right.
pub fn dib_bottom_up(w: u32, h: u32, rgba: &[u8]) -> Vec<u8> {
    let row = (w * 4) as usize;
    let mut dib = Vec::with_capacity(40 + row * h as usize);
    let header: [i32; 10] = [40, w as i32, h as i32, 1 | (32 << 16), 0, (row * h as usize) as i32, 2835, 2835, 0, 0];
    for v in header {
        dib.extend_from_slice(&v.to_le_bytes());
    }
    for y in (0..h as usize).rev() {
        for px in rgba[y * row..(y + 1) * row].as_chunks::<4>().0 {
            dib.extend_from_slice(&[px[2], px[1], px[0], px[3]]);
        }
    }
    dib
}

#[cfg(windows)]
mod win {
    use crate::i18n::t;
    use windows::Win32::Foundation::{GlobalFree, HANDLE};
    use windows::Win32::System::DataExchange::{CloseClipboard, EmptyClipboard, OpenClipboard, RegisterClipboardFormatW, SetClipboardData};
    use windows::Win32::System::Memory::{GMEM_MOVEABLE, GlobalAlloc, GlobalLock, GlobalUnlock};
    use windows::core::w;

    pub const CF_DIB: u32 = windows::Win32::System::Ole::CF_DIB.0 as u32;
    pub const CF_UNICODETEXT: u32 = windows::Win32::System::Ole::CF_UNICODETEXT.0 as u32;

    pub fn html_format() -> u32 {
        // SAFETY: registering a named format is idempotent and thread-safe.
        unsafe { RegisterClipboardFormatW(w!("HTML Format")) }
    }

    pub fn png_format() -> u32 {
        // SAFETY: registering a named format is idempotent and thread-safe.
        unsafe { RegisterClipboardFormatW(w!("PNG")) }
    }

    /// Opens the clipboard, retrying a little: another program may hold it for a moment.
    fn open() -> bool {
        for _ in 0..10 {
            // SAFETY: a plain call; closed by the caller.
            if unsafe { OpenClipboard(None) }.is_ok() {
                return true;
            }
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        false
    }

    /// Replaces the clipboard with `formats`.
    pub fn put(formats: &[(u32, Vec<u8>)]) -> Result<(), String> {
        if !open() {
            return Err(t("Буфер обмена занят другой программой", "Another program is holding the clipboard").into());
        }
        // SAFETY: the clipboard is open; each global passes to the system when SetClipboardData succeeds
        // and is freed here when it does not.
        let ok = unsafe {
            let _ = EmptyClipboard();
            formats.iter().all(|(format, data)| {
                let Ok(g) = GlobalAlloc(GMEM_MOVEABLE, data.len().max(1)) else { return false };
                let p = GlobalLock(g) as *mut u8;
                if p.is_null() {
                    let _ = GlobalFree(Some(g));
                    return false;
                }
                std::ptr::copy_nonoverlapping(data.as_ptr(), p, data.len());
                let _ = GlobalUnlock(g);
                if SetClipboardData(*format, Some(HANDLE(g.0))).is_ok() {
                    true
                } else {
                    let _ = GlobalFree(Some(g));
                    false
                }
            })
        };
        // SAFETY: paired with the open above.
        unsafe {
            let _ = CloseClipboard();
        }
        if ok { Ok(()) } else { Err(t("Не получилось положить в буфер обмена", "Could not put it on the clipboard").into()) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode(w: u32, h: u32, color: png::ColorType, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut out, w, h);
            enc.set_color(color);
            enc.set_depth(png::BitDepth::Eight);
            enc.write_header().unwrap().write_image_data(data).unwrap();
        }
        out
    }

    #[test]
    fn png_rgb_and_rgba_decode_to_rgba() {
        let rgba = encode(2, 1, png::ColorType::Rgba, &[1, 2, 3, 4, 5, 6, 7, 8]);
        assert_eq!(decode_png(&rgba), Some((2, 1, vec![1, 2, 3, 4, 5, 6, 7, 8])));
        let rgb = encode(2, 1, png::ColorType::Rgb, &[1, 2, 3, 5, 6, 7]);
        assert_eq!(decode_png(&rgb), Some((2, 1, vec![1, 2, 3, 255, 5, 6, 7, 255])));
        assert_eq!(decode_png(b"not a png"), None);
        let gray = encode(2, 1, png::ColorType::Grayscale, &[0, 200]);
        assert_eq!(decode_png(&gray), Some((2, 1, vec![0, 0, 0, 255, 200, 200, 200, 255])));
        let gray_a = encode(1, 1, png::ColorType::GrayscaleAlpha, &[100, 50]);
        assert_eq!(decode_png(&gray_a), Some((1, 1, vec![100, 100, 100, 50])));
    }

    #[test]
    fn dib_is_bottom_up_bgra() {
        // 1 × 2: top red, bottom blue
        let dib = dib_bottom_up(1, 2, &[255, 0, 0, 255, 0, 0, 255, 255]);
        assert_eq!(dib.len(), 40 + 8);
        assert_eq!(i32::from_le_bytes(dib[8..12].try_into().unwrap()), 2, "positive height = bottom-up");
        assert_eq!(&dib[40..44], &[255, 0, 0, 255], "the first row is the bottom one (blue), as BGRA");
        assert_eq!(&dib[44..48], &[0, 0, 255, 255], "then the top one (red)");
    }
}
