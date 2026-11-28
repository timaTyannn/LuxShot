//! A table in recognised text. Windows OCR gives words with their boxes; words standing in columns
//! become cells, so a table pasted into Excel, Google Sheets or Word lands cell by cell. On the
//! clipboard it goes twice: as tab-separated text (CF_UNICODETEXT: Excel, Notepad) and as an HTML table
//! («HTML Format»: Word, Sheets, mail).
//!
//! How: words → rows by their vertical centres; within a row, words closer than a word's height make a
//! cell; the cells of the rows with two or more cells are projected on the horizontal axis, and where
//! they overlap is a column (a caption over the whole width is left out, so it cannot glue columns).
//! Every cell then goes to the first column it touches.

/// A word as OCR found it: its text and box in the picture's pixels.
#[derive(Clone, Debug, PartialEq)]
pub struct Word {
    pub text: String,
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

/// Rows of cells, every row as wide as the table.
#[derive(Clone, Debug, PartialEq)]
pub struct Table {
    pub rows: Vec<Vec<String>>,
    pub cols: usize,
}

struct Cell {
    text: String,
    x0: f32,
    x1: f32,
}

/// The table in `words`, or `None` when the words do not stand in at least two columns and two rows.
pub fn detect(words: &[Word]) -> Option<Table> {
    let words: Vec<&Word> = words.iter().filter(|w| !w.text.trim().is_empty() && w.h > 0.0).collect();
    if words.len() < 4 {
        return None;
    }
    let mut heights: Vec<f32> = words.iter().map(|w| w.h).collect();
    heights.sort_by(f32::total_cmp);
    let unit = heights[heights.len() / 2];

    // rows: by vertical centre, a new row when the centre is more than half a word lower
    let mut sorted = words.clone();
    sorted.sort_by(|a, b| (a.y + a.h / 2.0).total_cmp(&(b.y + b.h / 2.0)));
    let mut rows: Vec<Vec<&Word>> = Vec::new();
    for w in sorted {
        let cy = w.y + w.h / 2.0;
        match rows.last_mut() {
            Some(row) if (cy - mean_centre(row)).abs() <= unit * 0.5 => row.push(w),
            _ => rows.push(vec![w]),
        }
    }

    // cells: words in a row closer than a word's height
    let cells: Vec<Vec<Cell>> = rows
        .iter_mut()
        .map(|row| {
            row.sort_by(|a, b| a.x.total_cmp(&b.x));
            let mut out: Vec<Cell> = Vec::new();
            for w in row.iter() {
                match out.last_mut() {
                    Some(c) if w.x - c.x1 <= unit * 0.9 => {
                        c.text.push(' ');
                        c.text.push_str(w.text.trim());
                        c.x1 = c.x1.max(w.x + w.w);
                    }
                    _ => out.push(Cell { text: w.text.trim().to_owned(), x0: w.x, x1: w.x + w.w }),
                }
            }
            out
        })
        .collect();

    let multi = cells.iter().filter(|r| r.len() >= 2).count();
    if multi < 2 || multi * 2 < cells.len() {
        return None;
    }

    // columns: where the cells of the multi-cell rows overlap on the horizontal axis
    let mut spans: Vec<(f32, f32)> = cells.iter().filter(|r| r.len() >= 2).flatten().map(|c| (c.x0, c.x1)).collect();
    spans.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut bands: Vec<(f32, f32)> = Vec::new();
    for (x0, x1) in spans {
        match bands.last_mut() {
            Some(b) if x0 <= b.1 + unit * 0.3 => b.1 = b.1.max(x1),
            _ => bands.push((x0, x1)),
        }
    }
    if bands.len() < 2 {
        return None;
    }

    let cols = bands.len();
    let rows = cells
        .into_iter()
        .map(|row| {
            let mut out = vec![String::new(); cols];
            for c in row {
                // the first column it touches (a caption over several columns starts in the first),
                // else the nearest one
                let i = bands
                    .iter()
                    .position(|&(b0, b1)| c.x0 <= b1 && c.x1 >= b0)
                    .unwrap_or_else(|| nearest(&bands, (c.x0 + c.x1) / 2.0));
                if !out[i].is_empty() {
                    out[i].push(' ');
                }
                out[i].push_str(&c.text);
            }
            out
        })
        .collect();
    Some(Table { rows, cols })
}

fn mean_centre(row: &[&Word]) -> f32 {
    row.iter().map(|w| w.y + w.h / 2.0).sum::<f32>() / row.len() as f32
}

fn nearest(bands: &[(f32, f32)], x: f32) -> usize {
    let dist = |&(b0, b1): &(f32, f32)| if x < b0 { b0 - x } else { x - b1 };
    (0..bands.len()).min_by(|&a, &b| dist(&bands[a]).total_cmp(&dist(&bands[b]))).unwrap_or(0)
}

/// Tab-separated rows (what Excel reads from plain text). Tabs and line breaks inside a cell become spaces.
pub fn tsv(t: &Table) -> String {
    t.rows
        .iter()
        .map(|r| r.iter().map(|c| c.replace(['\t', '\r', '\n'], " ")).collect::<Vec<_>>().join("\t"))
        .collect::<Vec<_>>()
        .join("\r\n")
}

/// A plain HTML table, escaped.
pub fn html(t: &Table) -> String {
    let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    let mut out = String::from("<table>");
    for r in &t.rows {
        out.push_str("<tr>");
        for c in r {
            out.push_str("<td>");
            out.push_str(&esc(c));
            out.push_str("</td>");
        }
        out.push_str("</tr>");
    }
    out.push_str("</table>");
    out
}

/// The clipboard's «HTML Format» (CF_HTML): a header with the byte offsets of the document and of the
/// fragment, then the HTML in UTF-8.
pub fn cf_html(fragment: &str) -> Vec<u8> {
    const HEAD: &str = "Version:0.9\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\nStartFragment:0000000000\r\nEndFragment:0000000000\r\n";
    let before = "<html><body>\r\n<!--StartFragment-->";
    let after = "<!--EndFragment-->\r\n</body></html>";
    let start_html = HEAD.len();
    let start_fragment = start_html + before.len();
    let end_fragment = start_fragment + fragment.len();
    let end_html = end_fragment + after.len();
    let head = format!(
        "Version:0.9\r\nStartHTML:{start_html:010}\r\nEndHTML:{end_html:010}\r\nStartFragment:{start_fragment:010}\r\nEndFragment:{end_fragment:010}\r\n"
    );
    let mut out = Vec::with_capacity(end_html + 1);
    out.extend_from_slice(head.as_bytes());
    out.extend_from_slice(before.as_bytes());
    out.extend_from_slice(fragment.as_bytes());
    out.extend_from_slice(after.as_bytes());
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Words laid out like a picture of text: (text, column x, row) with 10 px tall words, 8 px a letter.
    fn layout(rows: &[&[(&str, f32)]]) -> Vec<Word> {
        rows.iter()
            .enumerate()
            .flat_map(|(r, cells)| {
                cells.iter().flat_map(move |&(text, x0)| {
                    // a cell of several words: each word after the last, 5 px apart
                    let mut x = x0;
                    text.split(' ')
                        .map(|w| {
                            let word = Word { text: w.to_owned(), x, y: 10.0 + r as f32 * 22.0, w: w.chars().count() as f32 * 8.0, h: 10.0 };
                            x += word.w + 5.0;
                            word
                        })
                        .collect::<Vec<_>>()
                })
            })
            .collect()
    }

    #[test]
    fn a_grid_becomes_rows_and_columns() {
        let words = layout(&[
            &[("Город", 0.0), ("Население", 160.0), ("Год", 300.0)],
            &[("Москва", 0.0), ("13 100 000", 160.0), ("2024", 300.0)],
            &[("Санкт Петербург", 0.0), ("5 600 000", 170.0), ("2024", 300.0)],
        ]);
        let t = detect(&words).expect("a table");
        assert_eq!(t.cols, 3);
        assert_eq!(t.rows[0], vec!["Город", "Население", "Год"]);
        assert_eq!(t.rows[1], vec!["Москва", "13 100 000", "2024"], "words of a cell stay together");
        assert_eq!(t.rows[2][0], "Санкт Петербург");
        assert_eq!(tsv(&t).lines().next(), Some("Город\tНаселение\tГод"));
    }

    #[test]
    fn empty_cells_stay_in_their_column() {
        let words = layout(&[&[("A", 0.0), ("B", 100.0), ("C", 200.0)], &[("1", 0.0), ("3", 200.0)], &[("4", 0.0), ("5", 100.0), ("6", 200.0)]]);
        let t = detect(&words).unwrap();
        assert_eq!(t.rows[1], vec!["1", "", "3"]);
    }

    #[test]
    fn a_caption_over_the_table_does_not_glue_the_columns() {
        let words = layout(&[&[("Итоги квартала по отделам компании", 0.0)], &[("Отдел", 0.0), ("Сумма", 150.0)], &[("Продажи", 0.0), ("120", 150.0)], &[("Склад", 0.0), ("80", 150.0)]]);
        let t = detect(&words).unwrap();
        assert_eq!(t.cols, 2);
        assert_eq!(t.rows[0][0], "Итоги квартала по отделам компании");
        assert_eq!(t.rows[2], vec!["Продажи", "120"]);
    }

    #[test]
    fn plain_text_is_not_a_table() {
        let words = layout(&[&[("Обычный текст в одну колонку", 0.0)], &[("и ещё одна строка текста", 0.0)], &[("и третья строка", 0.0)]]);
        assert!(detect(&words).is_none());
        assert!(detect(&layout(&[&[("A", 0.0), ("B", 100.0)]])).is_none(), "one row is not a table");
        assert!(detect(&[]).is_none());
    }

    #[test]
    fn a_wobbly_baseline_stays_one_row() {
        let mut words = layout(&[&[("a", 0.0), ("b", 100.0)], &[("c", 0.0), ("d", 100.0)]]);
        words[1].y += 3.0;
        let t = detect(&words).unwrap();
        assert_eq!(t.rows.len(), 2);
    }

    #[test]
    fn html_is_escaped_and_cf_html_offsets_point_at_it() {
        let t = Table { rows: vec![vec!["<a>".into(), "R&D".into()], vec!["x".into(), "\"y\"".into()]], cols: 2 };
        let h = html(&t);
        assert_eq!(h, "<table><tr><td>&lt;a&gt;</td><td>R&amp;D</td></tr><tr><td>x</td><td>&quot;y&quot;</td></tr></table>");
        let cf = cf_html(&h);
        let text = String::from_utf8(cf.clone()).unwrap();
        let num = |key: &str| -> usize {
            let at = text.find(key).unwrap() + key.len();
            text[at..at + 10].parse().unwrap()
        };
        assert_eq!(&cf[num("StartFragment:")..num("EndFragment:")], h.as_bytes());
        assert!(text[num("StartHTML:")..].starts_with("<html>"));
        assert_eq!(num("EndHTML:"), cf.len());
        assert_eq!(tsv(&Table { rows: vec![vec!["a\tb".into(), "c\nd".into()]], cols: 2 }), "a b\tc d");
    }
}
