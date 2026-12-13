# Changelog

## 0.1.0

- Initial release: zero-dependency library and CLI.
- Repairs code fences, surrounding prose, trailing commas, single-quoted
  strings, raw control characters in strings, unquoted keys, Python-style
  literals, and truncated strings/containers.
- Every repair is reported in `actions`; ambiguous or lossy repairs also
  produce `warnings`. Unrepairable input returns `ok: false` instead of a
  guessed value.
