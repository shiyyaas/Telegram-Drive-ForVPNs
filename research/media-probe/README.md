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

## Fixtures

`fixtures/*.mp4` are committed so the probe is hermetic in CI. They are
generated from FFmpeg's synthetic `testsrc2` pattern (no third-party media,
no personal data) with the command below; the JPEG fixtures are generated at
run time by `media-probe fixture` because they carry EXIF written by the probe.

```bash
ffmpeg -f lavfi -i testsrc2=size=320x180:rate=15 -t 2 -c:v libx264 -pix_fmt yuv420p \
  -crf 35 -movflags +faststart -y fixtures/video-faststart.mp4
ffmpeg -f lavfi -i testsrc2=size=320x180:rate=15 -t 2 -c:v libx264 -pix_fmt yuv420p \
  -crf 35 -y fixtures/video-moov-end.mp4
ffmpeg -f lavfi -i testsrc2=size=320x180:rate=15 -t 2 -f lavfi -i sine=frequency=440:sample_rate=48000 \
  -c:v libx264 -pix_fmt yuv420p -crf 35 -c:a aac -shortest -y fixtures/video-audio.mp4
```
