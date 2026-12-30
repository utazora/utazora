#!/bin/bash
# linux-libs.sh [more packages]: what a Linux computer needs to build the desktop app.
# GitHub's own mirror takes 20 seconds, and some days 20 minutes. After three minutes the download comes from Ubuntu itself.
set -e
libs=(libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev "$@")
download() { sudo timeout "$1" apt-get update && sudo timeout "$1" apt-get install -y --download-only "${libs[@]}"; }
download 180 || { sudo sed -i '/azure\./d' /etc/apt/apt-mirrors.txt; download 480; }
sudo apt-get install -y "${libs[@]}"
