# lms

A mono repo for the Learning Management System

This is a *flat* monorepo - it does not follow the "traditional" apps/packages layout.
It has 3 main packages:
```
.
├── backend
│   ├── package.json
│   ├── src/
│   └── README.md
├── frontend
│   ├── index.ts
│   ├── package.json
│   └── README.md
├── shared
│   ├── spec/
│   ├── index.ts
│   ├── package.json
│   └── README.md
├── docs/
├── package.json
└── README.md
```

The `backend` and `frontend` are "apps" whereas `shared` is a "library"/"package".

## Tech Stack
- JS runtime/package manager: `bun`
  
  `bun` is significantly faster than `Node.js` and `npm`. Moreover, it **deduplicates** packages - i.e. will symlink packages inside child `node_modules/` to that package in the root `node_modules/`.
- Using `oxc` tools (`oxfmt` + `oxlint`) for formatting and linting.
- `vite` for the frontend.
- Some commands are defined in the `package.json` scripts.


## Setup
Just run `bun install` at the root, I've wired everything up to have a great DX.