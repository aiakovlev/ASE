# Bridge Lab

A browser game for science classes. Students build wooden bridges on a grid, drive a truck across, and see the force in every member and joint. When something breaks, the game shows the weakest point and why it failed. Each design gets a Science Olympiad style score:

**efficiency = max truck load ÷ bridge mass**

## Play

Open `index.html` in any modern browser (Chrome, Edge, Firefox, Safari, Chromebook). Nothing to install, no account, no server.

## Publish with GitHub Pages

1. Create a new repository on GitHub and upload all files from this folder (at least `index.html`).
2. In the repository, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, then **Save**.
4. After a minute the game is live at `https://<your-username>.github.io/<repository-name>/`.

## What students do

- Build with four square timber sizes (5, 10, 15, 20 cm). Everything snaps to a 1 m grid. Drawing over a member replaces it with the selected size.
- Lay a road deck from bank to bank, then add members so the bridge cannot fold.
- Test with the truck. A red line along a member means it is pulled (tension), blue means pushed (compression), and a thicker line means a bigger force. Labels show the force in each member and the load on each joint in kN.
- Open Theory for bridge anatomy, loads, tension and compression, buckling, bending, supports, a glossary, and 17 bridge types worked out by the same calculator.
- Open the force graph to see how the load on each joint or member changes as the truck moves, and where its critical position is.
- Read the result: max truck load, bridge mass, efficiency, cost against budget, busiest joint, and the weakest member or joint.
- Save each trial in the lab notebook with its bridge type and notes, then write a claim–evidence–reasoning conclusion. Data exports as CSV.

## The seven sites

| Site | Span | Truck | Pushes students toward |
|---|---|---|---|
| 1 Creek Crossing | 8 m | 4 t | King post, queen post |
| 2 Ship Channel | 16 m | 8 t | Through trusses: Pratt, Howe, Warren (nothing below the road) |
| 3 Under the Flight Path | 16 m | 8 t | Deck truss (nothing above the road) |
| 4 Canyon Arch | 24 m | 10 t | Deck arch (low anchors on canyon walls) |
| 5 Power Line River | 24 m | 10 t | Cable-stayed or a shallow truss (towers allowed on the banks) |
| 6 Island Pier | 32 m | 12 t | Continuous truss or two spans |
| 7 Efficiency Lab | 12 m | 6 t | Fair test site to compare any types |

Stars: cross safely, stay within budget, reach the site's efficiency target.

## The physics

- 2D pin-jointed truss solved with the direct stiffness method. Members carry only push or pull.
- Timber: 500 kg/m³, E = 11 GPa, tension strength 30 MPa, crushing strength 25 MPa.
- Push limit is the smaller of crushing (25 MPa × area) and Euler buckling (π²EI ÷ L²).
- Steel joint plates hold 450 kN and weigh 12 kg. Road deck adds 40 kg/m.
- g = 10 N/kg. The truck puts 35% of its weight on the front axle and 65% on the rear, 4 m apart.
- Max load is found exactly: member forces vary linearly between road joints, so the worst case always has an axle on a joint.
- One anchor at each end of the road is a roller (it slides sideways), so arches need the low pinned anchors or a tie.

Simplifications: no bending in members, no wind or dynamic effects, linear elastic behaviour until a member breaks. The collapse animation is for show; the pass/fail result comes from the structural calculation.

## Data and privacy

Designs, stars and notebooks are stored only in the browser (localStorage). Nothing is sent anywhere. Students can save a notebook file to hand in or to move to another computer. The page loads the Atkinson Hyperlegible fonts from Google Fonts and falls back to Verdana offline.

## For developers

- `src/engine.js` – structural solver (no browser code, runs in Node)
- `src/levels.js` – the building sites
- `src/templates.js` – bridge-type diagrams for the guide
- `src/ui.js`, `src/app.html` – the game
- `python3 build.py` – rebuilds `index.html` from `src/`
- `node tests/test_engine.js` and `node tests/test_templates.js` – physics checks
- `node tests/browser_test.js <folder>` – end-to-end test with Playwright and screenshots

## License

MIT – see `LICENSE`.
