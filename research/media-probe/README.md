# media-probe

Research harness for [ORIGINAL-MEDIA-RESEARCH.md](../../ORIGINAL-MEDIA-RESEARCH.md).

It measures the cost of turning an original photo or video into a thumbnail and
of reading capture metadata, using synthetic fixtures that are generated at run
time. Nothing here ships with the application and no user media is involved.

```bash
cargo build --release --locked
./target/release/media-probe fixture --dir fixtures
./target/release/media-probe jpeg-thumb --file fixtures/photo-12mp.jpg --edge 320 --method scaled
./target/release/media-probe exif --file fixtures/photo-12mp.jpg
./target/release/media-probe container --file fixtures/video-moov-end.mp4
```

`jpeg-thumb --method` selects the decoding strategy:

| Method | What it does |
|---|---|
| `full` | Decodes every pixel with the `image` crate, then resizes |
| `scaled` | `zune-jpeg` reduced IDCT (n/8), then resizes |
| `stream` | `zune-jpeg` scanline streaming into a pre-averaged target buffer |

Every subcommand prints one JSON line. The
[research workflow](../../.github/workflows/research-media.yml) runs the same
commands on `ubuntu-latest` and `windows-latest` and uploads the raw results.
