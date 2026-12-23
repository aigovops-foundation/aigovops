#!/usr/bin/env bash
# Read-only check: does this host have room for Postiz? Changes nothing.
#   ssh root@<host> 'bash -s' < deploy/postiz/preflight.sh
# Exit 0 = fits, 1 = does not fit.
set -u
NEED_RAM_MB=3000   # the stack settles near 2.5 GB; Postiz recommends 4 GB for the host
NEED_DISK_GB=15    # images about 5 GB, plus database, uploads and 14 nightly backups

ram_mb=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo)
total_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
disk_gb=$(df -BG --output=avail / | tail -1 | tr -dc '0-9')
cpus=$(nproc)

echo "host:          $(hostname)"
echo "cpus:          $cpus (need 2)"
echo "RAM available: ${ram_mb} MB of ${total_mb} MB (need ${NEED_RAM_MB} MB)"
echo "disk free on /: ${disk_gb} GB (need ${NEED_DISK_GB} GB)"
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  echo "docker:        $(docker --version)"
else
  echo "docker:        missing (deploy.sh needs Docker with the compose plugin)"
fi
if command -v ss >/dev/null 2>&1; then
  web=$(ss -ltnH 2>/dev/null | awk '{print $4}' | grep -E ':(80|443)$' | sort -u | tr '\n' ' ')
  if [ -n "$web" ]; then
    echo "ports 80/443:  in use ($web) -> keep the host's own web server, do not start the caddy profile"
  else
    echo "ports 80/443:  free -> deploy.sh can start the caddy profile"
  fi
fi

fits=0
[ "$cpus" -ge 2 ] || fits=1
[ "$ram_mb" -ge "$NEED_RAM_MB" ] || fits=1
[ "$disk_gb" -ge "$NEED_DISK_GB" ] || fits=1
if [ "$fits" -eq 0 ]; then echo "RESULT: fits"; else echo "RESULT: does not fit"; fi
exit "$fits"
