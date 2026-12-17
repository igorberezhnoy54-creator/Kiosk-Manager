"""Генерация .xlsx без внешних библиотек (только stdlib: zipfile + XML).

.xlsx — ZIP-архив с частями OOXML. Собираем минимальную валидную книгу:
[Content_Types].xml, _rels/.rels, xl/workbook.xml, xl/_rels/workbook.xml.rels,
xl/styles.xml, xl/worksheets/sheetN.xml. Строки — inline (t="inlineStr"),
без sharedStrings; числа — <v>. Используется для экспорта таблицы ответов
форм (GET /api/forms/submissions/export).
"""
import io
import zipfile
from typing import List, Sequence, Tuple, Union
from xml.sax.saxutils import escape

# Ячейка: строка / число / None (пусто).
Cell = Union[str, int, float, None]
# Лист: (имя, строки) где строки — list[list[Cell]].
Sheet = Tuple[str, List[List[Cell]]]

# Символы, запрещённые в именах листов Excel (+ кавычки — для safe attr).
_INVALID_SHEET_CHARS = set('[]:*?/\\\'"')


def _sheet_name(raw: str, index: int, used: set) -> str:
    """Безопасное имя листа: замена запрещённых символов, ≤31 знак, уникальность."""
    name = "".join(
        "_" if ch in _INVALID_SHEET_CHARS else ch for ch in (raw or "").strip()
    )
    name = name[:31] or f"Лист {index + 1}"
    base = name
    n = 1
    while name.lower() in used:
        suffix = f" ({n})"
        name = base[: 31 - len(suffix)] + suffix
        n += 1
    used.add(name.lower())
    return name


def _col_letter(idx: int) -> str:
    """Индекс колонки (0-based) -> буква Excel (A, B, ..., Z, AA, ...)."""
    result = ""
    idx += 1
    while idx > 0:
        idx, rem = divmod(idx - 1, 26)
        result = chr(65 + rem) + result
    return result


def _cell_xml(ref: str, value: Cell) -> str:
    if value is None or value == "":
        return f'<c r="{ref}"/>'
    if isinstance(value, bool):
        value = int(value)
    if isinstance(value, (int, float)):
        return f"<c r=\"{ref}\"><v>{value}</v></c>"
    text = escape(str(value))
    return (
        f'<c r="{ref}" t="inlineStr">'
        f'<is><t xml:space="preserve">{text}</t></is></c>'
    )


def _sheet_xml(rows: Sequence[Sequence[Cell]]) -> str:
    parts = [
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
        '<worksheet xmlns="http://schemas.openxmlformats.org/'
        'spreadsheetml/2006/main"><sheetData>',
    ]
    for row_idx, row in enumerate(rows, start=1):
        cells = "".join(
            _cell_xml(f"{_col_letter(col_idx)}{row_idx}", value)
            for col_idx, value in enumerate(row)
        )
        parts.append(f'<row r="{row_idx}">{cells}</row>')
    parts.append("</sheetData></worksheet>")
    return "".join(parts)


_STYLES_XML = (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    '<styleSheet xmlns="http://schemas.openxmlformats.org/'
    'spreadsheetml/2006/main">'
    '<fonts count="1"><font><sz val="11"/>'
    '<name val="Calibri"/></font></fonts>'
    '<fills count="1"><fill>'
    '<patternFill patternType="none"/></fill></fills>'
    '<borders count="1"><border/></borders>'
    '<cellStyleXfs count="1"><xf/></cellStyleXfs>'
    '<cellXfs count="1"><xf xfId="0"/></cellXfs>'
    "</styleSheet>"
)


def build_xlsx(sheets: List[Sheet]) -> bytes:
    """Собрать .xlsx (bytes) из sheets = [(имя, rows), ...]."""
    if not sheets:
        sheets = [("Лист 1", [[]])]
    used: set = set()
    names = [_sheet_name(name, i, used) for i, (name, _) in enumerate(sheets)]

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        overrides = [
            '<Override PartName="/xl/workbook.xml" ContentType='
            '"application/vnd.openxmlformats-officedocument'
            '.spreadsheetml.sheet.main+xml"/>',
        ]
        for i in range(len(sheets)):
            overrides.append(
                f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" '
                "ContentType="
                '"application/vnd.openxmlformats-officedocument'
                '.spreadsheetml.worksheet+xml"/>'
            )
        overrides.append(
            '<Override PartName="/xl/styles.xml" ContentType='
            '"application/vnd.openxmlformats-officedocument'
            '.spreadsheetml.styles+xml"/>'
        )
        zf.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/'
            'package/2006/content-types">'
            '<Default Extension="rels" ContentType='
            '"application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            + "".join(overrides)
            + "</Types>",
        )
        zf.writestr(
            "_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/'
            'package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/'
            'officeDocument/2006/relationships/officeDocument" '
            'Target="xl/workbook.xml"/></Relationships>',
        )
        sheet_tags = "".join(
            f'<sheet name="{escape(names[i])}" sheetId="{i + 1}" '
            f'r:id="rId{i + 1}"/>'
            for i in range(len(sheets))
        )
        zf.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/'
            'spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats'
            '.org/officeDocument/2006/relationships">'
            f"<sheets>{sheet_tags}</sheets></workbook>",
        )
        rels = "".join(
            f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats'
            '.org/officeDocument/2006/relationships/worksheet" '
            f'Target="worksheets/sheet{i + 1}.xml"/>'
            for i in range(len(sheets))
        )
        rels += (
            f'<Relationship Id="rId{len(sheets) + 1}" Type='
            '"http://schemas.openxmlformats.org/officeDocument/2006/'
            'relationships/styles" Target="styles.xml"/>'
        )
        zf.writestr(
            "xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/'
            'package/2006/relationships">'
            + rels
            + "</Relationships>",
        )
        zf.writestr("xl/styles.xml", _STYLES_XML)
        for i, (_, rows) in enumerate(sheets):
            zf.writestr(
                f"xl/worksheets/sheet{i + 1}.xml", _sheet_xml(rows)
            )
    return buf.getvalue()
