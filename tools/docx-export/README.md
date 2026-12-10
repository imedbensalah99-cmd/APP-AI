# OMDA DOCX Export

Dependency-free Node.js generator for real Office Open XML .docx files. Uses a minimal ZIP Store writer and fixed OOXML parts; no package, network request, model call, template download, macro, or remote asset is used.

## Run

    node tools/docx-export/cli.mjs tools/docx-export/example.input.json ./application-review.docx

Use --force only when intentionally replacing an existing output. The CLI refuses overwrite by default, requires a .docx extension, refuses input/output identity, and does not create parent directories.

Input JSON supports title, optional subtitle, up to 50 paragraphs and 30 bullets. Input is limited to 64 KiB; generated DOCX to 128 KiB; aggregate text to 24,000 characters. XML text is escaped and control characters are rejected.

The document contains no macros, embedded objects, external relationships, hyperlinks, images or remote resources. It is a basic editable DOCX, not a full-fidelity CV layout engine.

    node --test tools/docx-export/index.test.mjs
    unzip -t application-review.docx

No application, email, upload, publishing, or deployment is performed.