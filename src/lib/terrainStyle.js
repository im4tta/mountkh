// Shared MapLibre style for the 3D terrain views: Esri satellite imagery over the Terrarium DEM.
const DEM_TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
const SATELLITE_TILES = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
const TOPO_TILES = [
  'https://a.tile.openstreetmap.org/{z}/{x}/{y}.png',
  'https://b.tile.openstreetmap.org/{z}/{x}/{y}.png',
  'https://c.tile.openstreetmap.org/{z}/{x}/{y}.png',
];

export const TERRAIN_STYLE = {
  version: 8,
  sources: {
    satellite: {
      type: 'raster',
      tiles: [SATELLITE_TILES],
      tileSize: 256,
      maxzoom: 19,
      attribution: 'Imagery &copy; Esri',
    },
    topo: {
      type: 'raster',
      tiles: TOPO_TILES,
      tileSize: 256,
      maxzoom: 19,
      attribution: '&copy; OpenStreetMap contributors',
    },
    dem: {
      type: 'raster-dem',
      tiles: [DEM_TILES],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 14,
      attribution: 'Terrain &copy; Mapzen / AWS Terrarium',
    },
    hillshadeDem: {
      type: 'raster-dem',
      tiles: [DEM_TILES],
      tileSize: 256,
      encoding: 'terrarium',
      maxzoom: 14,
    },
  },
  layers: [
    { id: 'satellite', type: 'raster', source: 'satellite', layout: { visibility: 'visible' } },
    { id: 'topo', type: 'raster', source: 'topo', layout: { visibility: 'none' } },
    {
      id: 'hillshade',
      type: 'hillshade',
      source: 'hillshadeDem',
      layout: { visibility: 'visible' },
      paint: {
        'hillshade-exaggeration': 0.32,
        'hillshade-shadow-color': '#3a2f22',
        'hillshade-highlight-color': '#fff6e5',
      },
    },
  ],
};

export const SKY = {
  light: {
    'sky-color': '#6fa8e3', 'sky-horizon-blend': 0.55, 'horizon-color': '#dbe7f2',
    'horizon-fog-blend': 0.7, 'fog-color': '#d3e0ec', 'fog-ground-blend': 0.4, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 11, 0.6, 14, 0],
  },
  // warm tropical daylight haze for the 3D trail and flyover
  day: {
    'sky-color': '#6f9fd8', 'sky-horizon-blend': 0.6, 'horizon-color': '#e9dcc6',
    'horizon-fog-blend': 0.75, 'fog-color': '#d6dde3', 'fog-ground-blend': 0.55, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 11, 0.7, 15, 0.15],
  },
  dark: {
    'sky-color': '#0b1433', 'sky-horizon-blend': 0.6, 'horizon-color': '#243562',
    'horizon-fog-blend': 0.7, 'fog-color': '#15214a', 'fog-ground-blend': 0.4, 'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 11, 0.6, 14, 0],
  },
};
export const EXAGGERATION = 1.35;
