#!/system/bin/sh
# Device-side launcher for the research runtime smoke test.
# Pushed to /data/local/tmp and executed there; keeps quoting off the host shell.
cd /data/local/tmp || exit 1
mkdir -p data
DATA_DIR=/data/local/tmp/data
RUST_LOG=info
export DATA_DIR RUST_LOG
nohup ./telegram-drive --no-browser > backend.log 2>&1 &
echo "launched"
