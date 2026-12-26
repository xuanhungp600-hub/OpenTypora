//! Validate the narrow, static vector vocabulary emitted by the local
//! formula and diagram exporters. Do not write arbitrary document SVG.
use super::Outcome;
use quick_xml::{events::Event, Reader, XmlVersion};
use std::collections::HashSet;

const SCHEMA: &str = include_str!("../../../src/vector-fields.json");
const NS: &str = "http://www.w3.org/2000/svg";
const INVALID: &str = "仅支持本地生成的静态 SVG，请改用 PNG 或 JPEG。";

pub(super) fn check(bytes: &[u8]) -> Outcome<()> {
    if bytes.len() > 8 * 1024 * 1024 {
        return Err("矢量图超过 8 MiB。".into());
    }
    let xml = std::str::from_utf8(bytes).map_err(|_| INVALID)?;
    let schema: std::collections::HashMap<&str, &str> =
        serde_json::from_str(SCHEMA).map_err(|_| INVALID)?;
    let tags: HashSet<_> = schema["elements"].split_whitespace().collect();
    let attrs: HashSet<_> = schema["attributes"]
        .split_whitespace()
        .chain(schema["presentation"].split_whitespace())
        .collect();
    let local = regex::Regex::new(r"^url\(#[A-Za-z0-9_.:-]+\)$").map_err(|_| INVALID)?;
    let mut reader = Reader::from_str(xml);
    reader.config_mut().expand_empty_elements = true;
    let mut depth = 0usize;
    let mut count = 0usize;
    let mut drawn = false;
    loop {
        match reader.read_event().map_err(|_| INVALID)? {
            Event::Start(node) => {
                let key = node.name();
                let tag = key.as_ref();
                if !tags.contains(tag)
                    || (depth == 0 && (tag != "svg" || count != 0))
                    || depth >= 128
                    || count >= 100_000
                {
                    return Err(INVALID.into());
                }
                drawn |= matches!(
                    tag,
                    "text"
                        | "path"
                        | "rect"
                        | "circle"
                        | "ellipse"
                        | "polygon"
                        | "line"
                        | "polyline"
                );
                let mut namespace = false;
                for item in node.attributes() {
                    let attr = item.map_err(|_| INVALID)?;
                    let name = attr.key.as_ref();
                    if !attrs.contains(name) {
                        return Err(INVALID.into());
                    }
                    let value = attr
                        .normalized_value(XmlVersion::Implicit1_0)
                        .map_err(|_| INVALID)?;
                    if name == "xmlns" {
                        if value != NS {
                            return Err(INVALID.into());
                        }
                        namespace = true;
                        continue;
                    }
                    let lower = value.to_ascii_lowercase();
                    if lower.contains(['\\', '@', '{', '}', ';', '<', '>'])
                        || lower.contains("/*")
                        || lower.contains("://")
                        || lower.contains("data:")
                        || lower.contains("javascript:")
                        || (lower.contains("url") && lower.contains('(') && !local.is_match(&value))
                    {
                        return Err(INVALID.into());
                    }
                }
                if depth == 0 && !namespace {
                    return Err(INVALID.into());
                }
                depth += 1;
                count += 1;
            }
            Event::End(_) if depth > 0 => depth -= 1,
            Event::Text(text) if depth > 0 || text.bytes().all(|c| c.is_ascii_whitespace()) => {}
            Event::GeneralRef(entity)
                if depth > 0
                    && matches!(entity.as_ref(), "lt" | "gt" | "amp" | "quot" | "apos") => {}
            Event::Eof if depth == 0 && drawn => return Ok(()),
            _ => return Err(INVALID.into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn static_vector_accepts_paths_and_labels_only() {
        let wrap = |body: &str| format!(r#"<svg xmlns="{NS}" viewBox="0 0 40 12">{body}</svg>"#);
        let sample = wrap(r##"<g fill="#345"><path d="M0 0L1 2"/><text>青 &amp; 白</text></g>"##);
        assert!(check(sample.as_bytes()).is_ok());
        for content in [
            "<script/>",
            "<image/>",
            "<g onload='bad()'/>",
            "<foreignObject/>",
            "<path fill='url(https://example.test/)'/>",
            "<g style='display:block'/>",
            "<rect fill='u&#114;l(data:image/)'/>",
            "<text xmlns='wrong'>x</text>",
            "<path href='other.svg'/>",
            "<path></g>",
            "</svg><svg>",
            "<!DOCTYPE svg>",
            "<path fill='url(//example.test/a)'/>",
            "<use/>",
            "<text>&unknown;</text>",
        ] {
            assert!(
                check(wrap(&format!("<rect/>{content}")).as_bytes()).is_err(),
                "{content}"
            );
        }
        assert!(check(wrap("").as_bytes()).is_err());
        assert!(check(
            wrap(&format!(
                "{}<path/>{}",
                "<g>".repeat(128),
                "</g>".repeat(128)
            ))
            .as_bytes()
        )
        .is_err());
        assert!(check(wrap(r##"<defs><linearGradient id="t"><stop stop-color="#456"/></linearGradient></defs><rect fill="url(#t)"/>"##).as_bytes()).is_ok());
    }
}
