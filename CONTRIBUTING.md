# Contributing

Thanks for helping improve structured-output-repair.

## Development

Requirements: Node.js 20 or newer. There are no dependencies to install.

```bash
npm test
npm run example
```

## Pull requests

- Keep changes focused; explain the model-output failure mode you are fixing.
- Every new repair must be reported in `actions`, and anything ambiguous or
  lossy must also produce a `warning`. Silent semantic changes are a bug.
- Add tests covering both the repaired value and the reported actions/warnings.
- Do not commit secrets or real user/model payloads; use synthetic examples.
