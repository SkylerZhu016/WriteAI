import difflib


def compute_diff_spans(original: str, suggested: str) -> list:
    """Compute diff spans between original and suggested text.

    Returns list of {type: 'unchanged'|'insert'|'delete', text: str}
    """
    matcher = difflib.SequenceMatcher(None, original, suggested)
    spans = []
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op == 'equal':
            spans.append({"type": "unchanged", "text": original[i1:i2]})
        elif op == 'delete':
            spans.append({"type": "delete", "text": original[i1:i2]})
        elif op == 'insert':
            spans.append({"type": "insert", "text": suggested[j1:j2]})
        elif op == 'replace':
            spans.append({"type": "delete", "text": original[i1:i2]})
            spans.append({"type": "insert", "text": suggested[j1:j2]})
    return spans


def apply_suggestion(chapter_content: str, original_span: str, suggested_span: str) -> str | None:
    """Apply a single suggestion to chapter content.

    Uses text-based matching (str.find), not position index.
    Returns updated content, or None if original_span not found.
    """
    pos = chapter_content.find(original_span)
    if pos == -1:
        return None  # Original span not found — may be outdated
    return chapter_content[:pos] + suggested_span + chapter_content[pos + len(original_span):]


def batch_apply_suggestions(chapter_content: str, suggestions: list) -> str:
    """Apply multiple suggestions in reverse order to avoid offset issues.

    Each suggestion: {original_span, suggested_span}
    """
    # Find positions and sort by position descending
    positioned = []
    for s in suggestions:
        pos = chapter_content.find(s["original_span"])
        if pos != -1:
            positioned.append((pos, s))

    # Sort by position descending (apply from end to start)
    positioned.sort(key=lambda x: x[0], reverse=True)

    for pos, s in positioned:
        chapter_content = (
            chapter_content[:pos]
            + s["suggested_span"]
            + chapter_content[pos + len(s["original_span"]):]
        )

    return chapter_content
