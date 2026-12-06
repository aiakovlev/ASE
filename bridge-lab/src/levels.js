/* Bridge Lab – building sites. Coordinates in metres, y up, road level y = 0. */
(function (root) {
  'use strict';
  const LEVELS = [
    {
      id: 'creek', name: 'Creek Crossing', span: 8, truckMass: 4000, budget: 1200, effTarget: 10,
      terrain: [[-40, 0], [0, 0], [0, -1.5], [0.6, -3.2], [1.6, -4], [6.4, -4], [7.4, -3.2], [8, -1.5], [8, 0], [48, 0]],
      water: -2.4,
      anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 8, y: 0, type: 'roller' }],
      zones: [],
      view: { x0: -5, x1: 13, y0: -5, y1: 6 },
      brief: 'A small creek, 8 m wide. Lay a road from bank to bank, then add members so the road cannot fold.',
      suggest: ['King post', 'Queen post'],
      hint: 'A road on its own will fold at the middle joint. Triangles cannot change shape – build one above the road.'
    },
    {
      id: 'channel', name: 'Ship Channel', span: 16, truckMass: 8000, budget: 3200, effTarget: 7.5,
      terrain: [[-40, 0], [0, 0], [0, -3], [0.8, -5.5], [2.5, -6.5], [13.5, -6.5], [15.2, -5.5], [16, -3], [16, 0], [56, 0]],
      water: -4.2,
      anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 16, y: 0, type: 'roller' }],
      zones: [{ x0: 0, x1: 16, y0: -6.5, y1: -0.25, label: 'Ship channel – keep clear below the road' }],
      view: { x0: -5, x1: 21, y0: -7.5, y1: 9 },
      brief: 'Boats use this river, so nothing may hang below the road. All the structure must go above the deck.',
      suggest: ['Pratt truss', 'Howe truss', 'Warren truss'],
      hint: 'A through truss puts the road on the bottom chord. Compare Pratt, Howe and Warren: which members are pulled and which are pushed?'
    },
    {
      id: 'flightpath', name: 'Under the Flight Path', span: 16, truckMass: 8000, budget: 3200, effTarget: 8.5,
      terrain: [[-40, 0], [0, 0], [0, -6.5], [1, -9], [2.5, -10], [13.5, -10], [15, -9], [16, -6.5], [16, 0], [56, 0]],
      water: -8.6,
      anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 16, y: 0, type: 'roller' }, { x: 0, y: -4, type: 'pin' }, { x: 16, y: -4, type: 'pin' }],
      zones: [{ x0: 0, x1: 16, y0: 0.6, y1: 40, label: 'Airport flight path – nothing above the road' }],
      view: { x0: -5, x1: 21, y0: -11, y1: 5 },
      brief: 'Planes fly low over this gorge. The road must be the highest part of the bridge, so the structure goes underneath.',
      suggest: ['Deck truss', 'Deck arch'],
      hint: 'Use the anchors on the cliff faces. Does a deck truss behave like an upside-down through truss?'
    },
    {
      id: 'canyon', name: 'Canyon Arch', span: 24, truckMass: 10000, budget: 5600, effTarget: 5.5,
      terrain: [[-40, 0], [0, 0], [0, -2], [1.5, -5], [3, -8], [4.5, -11], [6, -12.5], [18, -12.5], [19.5, -11], [21, -8], [22.5, -5], [24, -2], [24, 0], [64, 0]],
      water: -11.8,
      anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 24, y: 0, type: 'roller' }, { x: 3, y: -8, type: 'pin' }, { x: 21, y: -8, type: 'pin' }],
      zones: [{ x0: 0, x1: 24, y0: 1, y1: 40, label: 'Avalanche path – nothing more than 1 m above the road' }],
      view: { x0: -5, x1: 29, y0: -13.5, y1: 8 },
      brief: 'A deep canyon with solid rock walls. Snow slides cross the road, so nothing may stick up above it.',
      suggest: ['Deck arch', 'Deck truss'],
      hint: 'An arch pushes outward on its supports. The low anchors on the canyon walls can take that push.'
    },
    {
      id: 'powerline', name: 'Power Line River', span: 24, truckMass: 10000, budget: 6000, effTarget: 5,
      terrain: [[-50, 0], [0, 0], [0, -3], [1, -6], [3, -7], [21, -7], [23, -6], [24, -3], [24, 0], [70, 0]],
      water: -5,
      anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 24, y: 0, type: 'roller' }, { x: -6, y: 0, type: 'pin' }, { x: -3, y: 0, type: 'pin' }, { x: 27, y: 0, type: 'pin' }, { x: 30, y: 0, type: 'pin' }],
      zones: [
        { x0: 0, x1: 24, y0: -7, y1: -0.25, label: 'Ship channel – keep clear' },
        { x0: 7, x1: 17, y0: 3, y1: 40, label: 'Power lines – keep clear above 3 m' }
      ],
      view: { x0: -9, x1: 33, y0: -8, y1: 18 },
      brief: 'A wide river with boats below and power lines above the middle. Tall towers are allowed on the banks.',
      suggest: ['Cable-stayed', 'Pratt truss', 'Warren truss'],
      hint: 'Build a tower at each bank, tie it back to the ground anchors, and hang the road from the tower top with long members in tension.'
    },
    {
      id: 'island', name: 'Island Pier', span: 32, truckMass: 12000, budget: 7500, effTarget: 5,
      terrain: [[-40, 0], [0, 0], [0, -2.5], [1, -6], [3, -7.5], [14.6, -7.5], [15, -6.8], [15, 0], [17, 0], [17, -6.8], [17.4, -7.5], [29, -7.5], [31, -6], [32, -2.5], [32, 0], [72, 0]],
      water: -5.5,
      anchors: [{ x: 0, y: 0, type: 'roller' }, { x: 32, y: 0, type: 'roller' }, { x: 16, y: 0, type: 'pin' }, { x: 15, y: -3, type: 'pin' }, { x: 17, y: -3, type: 'pin' }],
      zones: [],
      view: { x0: -5, x1: 37, y0: -9, y1: 17 },
      brief: 'A long crossing with a stone pier in the middle. Use the pier to split the job into two spans – or one continuous bridge.',
      suggest: ['Continuous truss', 'Cantilever truss'],
      hint: 'Does one long truss over the pier carry more than two separate short ones? Look at the forces right above the pier.'
    },
    {
      id: 'lab', name: 'Efficiency Lab', span: 12, truckMass: 6000, budget: 4000, effTarget: 10,
      terrain: [[-40, 0], [0, 0], [0, -5], [1, -7], [11, -7], [12, -5], [12, 0], [52, 0]],
      water: -5.5,
      anchors: [{ x: 0, y: 0, type: 'pin' }, { x: 12, y: 0, type: 'roller' }, { x: 0, y: -3, type: 'pin' }, { x: 12, y: -3, type: 'pin' }],
      zones: [],
      view: { x0: -5, x1: 17, y0: -8, y1: 8 },
      brief: 'The same site for every design, like a Science Olympiad bridge event. Build any type you like and compare efficiency = max load ÷ bridge mass.',
      suggest: ['Any type – compare them'],
      hint: 'Keep the site the same and change one thing at a time: the bridge type, the depth, or the member sizes.'
    }
  ];
  LEVELS.forEach(l => { l.roadStart = 0; l.roadEnd = 1; });
  if (typeof module !== 'undefined' && module.exports) module.exports = LEVELS;
  root.BRIDGE_LEVELS = LEVELS;
})(typeof window !== 'undefined' ? window : globalThis);
