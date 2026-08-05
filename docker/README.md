# Docker

This fork isn't published on the npm registry (the name is already taken by
the original `node-red-contrib-youless`), and Node-RED's "Manage palette →
Install" UI only searches the registry catalogue — it can't install
directly from a GitHub URL. So instead of running `npm install
AToom74/node-red-contrib-youless-se` by hand inside a running container,
build it into your Node-RED image once, at build time, using the
`Dockerfile` in this folder.

## Plain `docker build`

```bash
docker build -f docker/Dockerfile -t my-node-red:youless-se .
docker run -d -p 1880:1880 -v node_red_data:/data my-node-red:youless-se
```

## docker compose

```bash
cd docker
docker compose build
docker compose up -d
```

## Upgrading

The install is pinned to a release tag via the `YOULESS_SE_REF` build arg
(default `v1.2.0`), so a rebuild won't silently pull in unreleased changes
from `main`. To upgrade, bump `YOULESS_SE_REF` to a newer tag and rebuild:

```bash
docker build -f docker/Dockerfile --build-arg YOULESS_SE_REF=v1.3.0 -t my-node-red:youless-se .
```

## Already have a custom image?

If you're building your own Node-RED image from a `package.json` rather
than from this `Dockerfile`, just add the dependency there instead and
run your normal build:

```json
"dependencies": {
  "node-red-contrib-youless-se": "github:AToom74/node-red-contrib-youless-se#v1.2.0"
}
```
