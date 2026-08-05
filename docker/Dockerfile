# Custom Node-RED image with node-red-contrib-youless-se baked in.
#
# This fork isn't published on the npm registry (the original
# node-red-contrib-youless already holds that package name), so instead
# of installing it by hand inside a running container, this Dockerfile
# bakes it into the image at build time — a normal `docker build` /
# `docker compose build` does the install, no shell access to a running
# container needed.
#
# Usage:
#   docker build -f docker/Dockerfile -t my-node-red:youless-se .
#   docker run -p 1880:1880 -v node_red_data:/data my-node-red:youless-se
#
# Or with docker-compose, see docker/docker-compose.yml in this folder.

FROM nodered/node-red:latest

# Pin to a specific release tag so a rebuild doesn't silently pull in
# unreleased changes from main. Update this ref when you want to upgrade.
ARG YOULESS_SE_REF=v1.2.0

# Install straight from GitHub (npm supports git refs natively) — this
# also pulls in youless-se's own dependencies (axios) correctly, unlike
# copying the two node files in by hand.
RUN npm install --no-update-notifier --no-fund --save \
    github:AToom74/node-red-contrib-youless-se#${YOULESS_SE_REF}
