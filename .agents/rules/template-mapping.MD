# Template Mapping Rules

- Every template entry must define `id`, `label`, `templatePath`, `dataPath`, `recordIdField`, `pinField`, `scalarMappings`, and optional `repeaters`.
- Word placeholders use `{placeholder_name}` syntax.
- `scalarMappings` maps Word placeholder names to JSON field paths.
- Repeating table data, such as `ky_nang`, must be handled through a `repeaters` entry.
- A repeater clones the DOCX table row that contains all placeholders declared in its `mappings`.
- JSON field paths may use dot notation for nested values.
- Uploaded DOCX placeholders should map to Google Sheet columns by exact name.
- Google Sheet imports must require a column matching `recordIdField` and a column matching `pinField`.
- Admin upload must extract placeholders from document body, headers, footers, footnotes, and endnotes.
- Placeholder extraction must tolerate Word splitting placeholder text across multiple text runs.
- Rendering must replace scalar placeholders across the same DOCX parts as extraction and tolerate split text runs.
- Split-run rendering must rebuild replacement text only from `<w:t>` text contents; never write XML fragments, table cells, or paragraph XML back into a text node.
- Scalar rendering must update only the text content inside affected `<w:t>` runs and preserve surrounding Word XML such as `<w:pPr>`, `<w:tabs>`, `<w:ind>`, and table structure.
- Exact-match Google Sheet columns become `scalarMappings` automatically; unmatched placeholders must be reported to the admin.
