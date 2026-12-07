const axios = require('axios');
const { roundToTwo } = require('../utils/routeCalculator');

const getOrsApiKey = () => {
  return process.env.OPENROUTESERVICE_KEY || '5b3ce3597851110001cf6248495a99f209a54de397d7d927a4a3f00b';
};

const fetchRouteLegSummary = async (coordsList, apiKey) => {
  // 1. Tier 1: OpenRouteService Driving Directions (supports 2+ waypoints via POST)
  if (apiKey) {
    try {
      const orsRes = await axios.post(
        'https://api.openrouteservice.org/v2/directions/driving-car',
        { coordinates: coordsList },
        {
          headers: {
            Authorization: apiKey,
            'Content-Type': 'application/json',
          },
          timeout: 7000,
        }
      );
      const summary = orsRes.data?.routes?.[0]?.summary || orsRes.data?.features?.[0]?.properties?.summary;
      if (summary && typeof summary.distance === 'number') {
        return {
          distanceKm: roundToTwo(summary.distance / 1000),
          durationHours: roundToTwo((summary.duration || 0) / 3600),
          durationMinutes: Math.round((summary.duration || 0) / 60),
          source: 'ORS',
        };
      }
    } catch (orsErr) {
      console.warn('[Routing] ORS API call failed, falling back to OSRM:', orsErr.message);
    }
  }

  // 2. Tier 2: OSRM Routing Fallback (supports 2+ waypoints)
  try {
    const coordPath = coordsList.map((c) => `${c[0]},${c[1]}`).join(';');
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${coordPath}?overview=false`;
    const osrmRes = await axios.get(osrmUrl, { timeout: 6000 });
    if (osrmRes.data?.routes?.length > 0) {
      const route = osrmRes.data.routes[0];
      return {
        distanceKm: roundToTwo(route.distance / 1000),
        durationHours: roundToTwo(route.duration / 3600),
        durationMinutes: Math.round((route.duration || 0) / 60),
        source: 'OSRM',
      };
    }
  } catch (osrmErr) {
    console.warn('[Routing] OSRM routing failed:', osrmErr.message);
  }

  return null;
};

/**
 * Calculates driving directions via server-side proxy (supports optional waypoints for C5 extra-stop detours)
 */
exports.calculateDirections = async (req, res) => {
  try {
    const { startCoords, endCoords, waypoints = [] } = req.body;

    if (!Array.isArray(startCoords) || startCoords.length < 2 || !Array.isArray(endCoords) || endCoords.length < 2) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_COORDINATES',
        message: 'startCoords and endCoords arrays [lon, lat] are required',
      });
    }

    const startLon = parseFloat(startCoords[0]);
    const startLat = parseFloat(startCoords[1]);
    const endLon = parseFloat(endCoords[0]);
    const endLat = parseFloat(endCoords[1]);

    if (!Number.isFinite(startLon) || !Number.isFinite(startLat) || !Number.isFinite(endLon) || !Number.isFinite(endLat)) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_COORDINATES',
        message: 'Coordinates must be valid finite numbers',
      });
    }

    const parsedWaypoints = [];
    if (Array.isArray(waypoints)) {
      for (const wp of waypoints) {
        if (!Array.isArray(wp) || wp.length < 2) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_COORDINATES',
            message: 'Each waypoint must be [lon, lat]',
          });
        }
        const wpLon = parseFloat(wp[0]);
        const wpLat = parseFloat(wp[1]);
        if (!Number.isFinite(wpLon) || !Number.isFinite(wpLat)) {
          return res.status(400).json({
            success: false,
            error: 'INVALID_COORDINATES',
            message: 'Waypoint coordinates must be valid finite numbers',
          });
        }
        parsedWaypoints.push([wpLon, wpLat]);
      }
    }

    const apiKey = getOrsApiKey();
    const directSummary = await fetchRouteLegSummary([[startLon, startLat], [endLon, endLat]], apiKey);
    if (!directSummary) {
      // No silent Haversine fallback: report routing unavailability explicitly (A3.3 / C5)
      return res.status(503).json({
        success: false,
        error: 'ROUTING_UNAVAILABLE',
        message: 'Route calculation failed. Routing services are unavailable.',
      });
    }

    if (parsedWaypoints.length > 0) {
      const fullCoords = [[startLon, startLat], ...parsedWaypoints, [endLon, endLat]];
      const multiSummary = await fetchRouteLegSummary(fullCoords, apiKey);
      if (!multiSummary) {
        return res.status(503).json({
          success: false,
          error: 'ROUTING_UNAVAILABLE',
          message: 'Extra stop detour route calculation failed. Routing services are unavailable.',
        });
      }
      const detourKm = roundToTwo(Math.max(0, multiSummary.distanceKm - directSummary.distanceKm));
      const detourMinutes = Math.max(0, multiSummary.durationMinutes - directSummary.durationMinutes);
      return res.status(200).json({
        success: true,
        distanceKm: multiSummary.distanceKm,
        durationHours: multiSummary.durationHours,
        durationMinutes: multiSummary.durationMinutes,
        directDistanceKm: directSummary.distanceKm,
        directDurationMinutes: directSummary.durationMinutes,
        detourKm,
        detourMinutes,
        source: multiSummary.source,
        isFallback: false,
        status: 'CONFIRMED_ROAD',
      });
    }

    return res.status(200).json({
      success: true,
      distanceKm: directSummary.distanceKm,
      durationHours: directSummary.durationHours,
      durationMinutes: directSummary.durationMinutes,
      detourKm: 0,
      detourMinutes: 0,
      source: directSummary.source,
      isFallback: false,
      status: 'CONFIRMED_ROAD',
    });
  } catch (error) {
    console.error('[Routing Controller Error]:', error);
    return res.status(500).json({
      success: false,
      error: 'ROUTING_ERROR',
      message: error.message || 'Internal error calculating route',
    });
  }
};

/**
 * Geocodes an address string via OpenRouteService server-side proxy
 */
exports.geocodeSearch = async (req, res) => {
  try {
    const query = (req.body?.query || req.query?.query || req.query?.text || '').toString().trim();

    if (!query) {
      return res.status(400).json({
        success: false,
        error: 'INVALID_QUERY',
        message: 'Search query string is required',
      });
    }

    const apiKey = getOrsApiKey();
    if (!apiKey) {
      return res.status(200).json({
        success: false,
        coords: null,
        message: 'OpenRouteService API key not configured',
      });
    }

    const orsUrl = `https://api.openrouteservice.org/geocode/search?api_key=${apiKey}&text=${encodeURIComponent(query)}`;
    const orsRes = await axios.get(orsUrl, { timeout: 5000 });

    if (orsRes.data?.features?.length > 0) {
      const coords = orsRes.data.features[0].geometry?.coordinates;
      if (Array.isArray(coords) && coords.length >= 2) {
        const lon = parseFloat(coords[0]);
        const lat = parseFloat(coords[1]);
        if (Number.isFinite(lon) && Number.isFinite(lat)) {
          return res.status(200).json({
            success: true,
            coords: [lon, lat],
          });
        }
      }
    }

    return res.status(200).json({
      success: false,
      coords: null,
    });
  } catch (error) {
    console.warn('[Routing Geocode Error]:', error.message);
    return res.status(200).json({
      success: false,
      coords: null,
      error: error.message,
    });
  }
};
