import React, { useEffect, useRef, useState, useCallback } from 'react';
import { X, ZoomIn, ZoomOut, Maximize2, RotateCw, Move, RefreshCw, MapPin, Smartphone, Image as ImageIcon, Grid3x3, Layers } from 'lucide-react';

// Import photo-sphere-viewer v5 and its CSS
import { Viewer } from '@photo-sphere-viewer/core';
import '@photo-sphere-viewer/core/index.css';

// Import plugins
import { MarkersPlugin } from '@photo-sphere-viewer/markers-plugin';
import '@photo-sphere-viewer/markers-plugin/index.css';
import { VirtualTourPlugin } from '@photo-sphere-viewer/virtual-tour-plugin';
import '@photo-sphere-viewer/virtual-tour-plugin/index.css';
import { GyroscopePlugin } from '@photo-sphere-viewer/gyroscope-plugin';
import { ResolutionPlugin } from '@photo-sphere-viewer/resolution-plugin';
import { SettingsPlugin } from '@photo-sphere-viewer/settings-plugin';
import '@photo-sphere-viewer/settings-plugin/index.css';
import { GalleryPlugin } from '@photo-sphere-viewer/gallery-plugin';
import '@photo-sphere-viewer/gallery-plugin/index.css';

const PhotoSphereViewer = ({ imageUrl, title, onClose, panoramaData = {}, allPanoramas = [] }) => {
  const viewerRef = useRef(null);
  const containerRef = useRef(null);
  const [viewer, setViewer] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [retryCount, setRetryCount] = useState(0);
  const [gyroscopeEnabled, setGyroscopeEnabled] = useState(false);
  const [showGallery, setShowGallery] = useState(false);
  const [currentQuality, setCurrentQuality] = useState('HD');
  const [isAutoRotating, setIsAutoRotating] = useState(false);

  const initViewer = useCallback(async () => {
    if (!containerRef.current || !imageUrl) return;

    // Cleanup previous viewer instance
    if (viewerRef.current) {
      try {
        viewerRef.current.destroy();
        viewerRef.current = null;
      } catch (e) {
        console.error('Error destroying previous viewer:', e);
      }
    }

    setIsLoading(true);
    setError(null);

    try {
      // Add a small delay to ensure DOM is ready
      await new Promise(resolve => setTimeout(resolve, 100));

      // Check if container still exists after delay
      if (!containerRef.current) {
        throw new Error('Container not available');
      }

      console.log('Initializing Photo Sphere Viewer with URL:', imageUrl);

      // Generate SD (Standard Definition) URL by replacing resolution parameter
      const sdUrl = imageUrl.replace('=s2048', '=s1024').replace('=s4096', '=s1024');
      const hdUrl = imageUrl;

      // Prepare gallery items for navigation
      const galleryItems = allPanoramas.map((pano, index) => ({
        id: pano.id || `pano-${index}`,
        name: pano.name || `Panorama ${index + 1}`,
        thumbnail: pano.thumbnailLink,
        panorama: pano.hdUrl || pano.webViewLink
      }));

      // Prepare plugins configuration
      const plugins = [
        // Markers Plugin - for hotspots and POI
        [MarkersPlugin, {
          markers: panoramaData?.markers || []
        }],
        // Settings Plugin (required for Resolution)
        [SettingsPlugin, {
          persist: true,
          storage: {
            get: (key) => localStorage.getItem(`psv_${key}`),
            set: (key, value) => localStorage.setItem(`psv_${key}`, value)
          }
        }],
        // Gyroscope Plugin - for mobile devices
        [GyroscopePlugin, {
          touchmove: true,
          absolutePosition: true
        }]
      ];

      // Add Resolution Plugin for quality switching
      plugins.push([ResolutionPlugin, {
        defaultResolution: 'HD',
        resolutions: [
          {
            id: 'SD',
            label: 'Standard Quality',
            panorama: sdUrl
          },
          {
            id: 'HD',
            label: 'High Quality',
            panorama: hdUrl
          }
        ]
      }]);

      // Add Gallery Plugin if multiple panoramas available
      if (allPanoramas.length > 1) {
        plugins.push([GalleryPlugin, {
          items: galleryItems,
          thumbnailSize: { width: 100, height: 75 },
          hideOnClick: true
        }]);
      }

      // Add Virtual Tour Plugin if tour data exists
      if (panoramaData?.tourNodes && panoramaData.tourNodes.length > 0) {
        plugins.push([VirtualTourPlugin, {
          nodes: panoramaData.tourNodes,
          startNodeId: panoramaData.currentNodeId || panoramaData.tourNodes[0]?.id,
          renderMode: '3d',
          transitionOptions: {
            showLoader: true,
            speed: '20rpm'
          }
        }]);
      }

      // Initialize Photo Sphere Viewer v5 with plugins
      const viewerInstance = new Viewer({
        container: containerRef.current,
        panorama: hdUrl,
        plugins: plugins,
        navbar: false, // We use custom controls
        defaultZoomLvl: 50,
        minFov: 30,
        maxFov: 90,
        loadingTxt: 'Loading panorama...',
        mousewheel: true,
        mousemove: true,
        keyboard: 'always',
        touchmoveTwoFingers: false,
        defaultPitch: panoramaData?.defaultPitch || 0,
        defaultYaw: panoramaData?.defaultYaw || 0,
        fisheye: 0,
        moveSpeed: 1.2,
        zoomSpeed: 1.5,
        withCredentials: false,
        canvasBackground: '#000000',
        moveInertia: true,
        mousewheelCtrlKey: false,
        // Progressive loading
        requestHeaders: {},
        // Cache support
        cache: true
      });

      // Event listeners for v5 API
      viewerInstance.addEventListener('ready', () => {
        setIsLoading(false);
        console.log('Photo Sphere Viewer is ready');
        
        // Add informational marker if no markers provided
        const markersPlugin = viewerInstance.getPlugin(MarkersPlugin);
        if (markersPlugin && (!panoramaData?.markers || panoramaData.markers.length === 0)) {
          markersPlugin.addMarker({
            id: 'info-marker',
            position: { yaw: 0, pitch: 0 },
            html: `
              <div style="
                background: rgba(0,150,136,0.95); 
                color: white; 
                padding: 10px 16px; 
                border-radius: 8px; 
                font-size: 14px;
                box-shadow: 0 4px 6px rgba(0,0,0,0.3);
                font-family: system-ui, -apple-system, sans-serif;
              ">
                <div style="display: flex; align-items: center; gap: 8px;">
                  <span style="font-size: 20px;">🌐</span>
                  <div>
                    <div style="font-weight: 600; margin-bottom: 4px;">${title}</div>
                    <div style="font-size: 12px; opacity: 0.9;">Click and drag to explore 360°</div>
                  </div>
                </div>
              </div>
            `,
            anchor: 'center center',
            visible: true,
            tooltip: {
              content: 'Welcome to 360° View',
              position: 'bottom center'
            }
          });
          
          // Hide info marker after 6 seconds
          setTimeout(() => {
            try {
              markersPlugin.removeMarker('info-marker');
            } catch (e) {
              // Marker might already be removed
            }
          }, 6000);
        }

        // Add sample markers for points of interest
        if (markersPlugin && panoramaData?.pointsOfInterest) {
          panoramaData.pointsOfInterest.forEach((poi, index) => {
            markersPlugin.addMarker({
              id: `poi-${index}`,
              position: poi.position || { yaw: (index * Math.PI / 2), pitch: 0 },
              html: `
                <div style="
                  background: rgba(255,255,255,0.95);
                  color: #333;
                  padding: 8px 12px;
                  border-radius: 6px;
                  font-size: 12px;
                  font-weight: 600;
                  box-shadow: 0 2px 8px rgba(0,0,0,0.2);
                  border: 2px solid #00968A;
                ">
                  ${poi.icon || '📍'} ${poi.label}
                </div>
              `,
              anchor: 'bottom center',
              tooltip: {
                content: poi.description || poi.label,
                position: 'top center'
              }
            });
          });
        }
      });

      viewerInstance.addEventListener('position-updated', (e) => {
        // Track user's current viewing position
        console.log('Position:', e.position);
      });

      viewerInstance.addEventListener('zoom-updated', (e) => {
        console.log('Zoom level:', e.zoomLevel);
      });

      // Resolution change event
      const resolutionPlugin = viewerInstance.getPlugin(ResolutionPlugin);
      if (resolutionPlugin) {
        resolutionPlugin.addEventListener('resolution-changed', (e) => {
          console.log('Resolution changed to:', e.resolutionId);
          setCurrentQuality(e.resolutionId);
        });
      }

      // Gallery item click event
      if (allPanoramas.length > 1) {
        const galleryPlugin = viewerInstance.getPlugin(GalleryPlugin);
        if (galleryPlugin) {
          galleryPlugin.addEventListener('show', () => {
            setShowGallery(true);
          });
          galleryPlugin.addEventListener('hide', () => {
            setShowGallery(false);
          });
        }
      }

      setViewer(viewerInstance);
      viewerRef.current = viewerInstance;

      // Set timeout to handle cases where ready event doesn't fire
      setTimeout(() => {
        if (viewerRef.current) {
          setIsLoading(false);
        }
      }, 5000);

    } catch (err) {
      console.error('Failed to initialize viewer:', err);
      setError(`Failed to initialize viewer: ${err.message}`);
      setIsLoading(false);
    }
  }, [imageUrl, panoramaData, allPanoramas, title]);

  useEffect(() => {
    initViewer();

    // Cleanup function
    return () => {
      if (viewerRef.current) {
        try {
          viewerRef.current.destroy();
          viewerRef.current = null;
        } catch (e) {
          console.error('Error destroying viewer:', e);
        }
      }
    };
  }, [imageUrl, retryCount, initViewer]);

  const handleRetry = () => {
    setRetryCount(prev => prev + 1);
  };

  const handleZoomIn = () => {
    if (viewer) {
      const currentZoom = viewer.getZoomLevel();
      viewer.zoom(Math.min(currentZoom + 10, 100));
    }
  };

  const handleZoomOut = () => {
    if (viewer) {
      const currentZoom = viewer.getZoomLevel();
      viewer.zoom(Math.max(currentZoom - 10, 0));
    }
  };

  const handleFullscreen = () => {
    if (viewer) {
      viewer.toggleFullscreen();
    }
  };

  const handleAutoRotate = () => {
    if (viewer) {
      if (viewer.isAutorotateEnabled()) {
        viewer.stopAutorotate();
        setIsAutoRotating(false);
      } else {
        viewer.startAutorotate();
        setIsAutoRotating(true);
      }
    }
  };

  const handleResetView = () => {
    if (viewer) {
      viewer.rotate({ yaw: 0, pitch: 0 });
      viewer.zoom(50);
    }
  };

  const handleToggleGyroscope = () => {
    if (viewer) {
      const gyroPlugin = viewer.getPlugin(GyroscopePlugin);
      if (gyroPlugin) {
        if (gyroscopeEnabled) {
          gyroPlugin.stop();
          setGyroscopeEnabled(false);
        } else {
          gyroPlugin.start().then(() => {
            setGyroscopeEnabled(true);
          }).catch((err) => {
            console.error('Gyroscope not available:', err);
            alert('Gyroscope is not available on this device or permission was denied.');
          });
        }
      }
    }
  };

  const handleToggleGallery = () => {
    if (viewer && allPanoramas.length > 1) {
      const galleryPlugin = viewer.getPlugin(GalleryPlugin);
      if (galleryPlugin) {
        if (showGallery) {
          galleryPlugin.hide();
        } else {
          galleryPlugin.show();
        }
      }
    }
  };

  const handleQualityChange = () => {
    if (viewer) {
      const resolutionPlugin = viewer.getPlugin(ResolutionPlugin);
      if (resolutionPlugin) {
        const newQuality = currentQuality === 'HD' ? 'SD' : 'HD';
        resolutionPlugin.setResolution(newQuality);
      }
    }
  };

  // Handle escape key to close
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 bg-black bg-opacity-95 flex flex-col">
      {/* Header */}
      <div className="bg-gray-900 text-white px-6 py-4 flex items-center justify-between border-b border-gray-700">
        <div className="flex items-center gap-4">
          <h2 className="text-xl font-bold truncate max-w-md" title={title}>
            {title}
          </h2>
          <span className="text-sm text-gray-400">360° Panorama View</span>
          {panoramaData?.gpsCoordinates && (
            <div className="flex items-center gap-2 text-sm text-teal-400 bg-gray-800 px-3 py-1 rounded-lg">
              <MapPin className="w-4 h-4" />
              <span>
                {panoramaData.gpsCoordinates.lat.toFixed(6)}, {panoramaData.gpsCoordinates.lng.toFixed(6)}
              </span>
            </div>
          )}
          <div className="flex items-center gap-2 text-xs">
            <span className={`px-2 py-1 rounded ${currentQuality === 'HD' ? 'bg-green-600' : 'bg-yellow-600'}`}>
              {currentQuality}
            </span>
          </div>
        </div>
        
        {/* Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={handleZoomIn}
            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
            title="Zoom In"
            data-testid="zoom-in-btn"
            disabled={!viewer}
          >
            <ZoomIn className="w-5 h-5" />
          </button>
          <button
            onClick={handleZoomOut}
            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
            title="Zoom Out"
            data-testid="zoom-out-btn"
            disabled={!viewer}
          >
            <ZoomOut className="w-5 h-5" />
          </button>
          <button
            onClick={handleAutoRotate}
            className={`p-2 rounded-lg transition-colors ${isAutoRotating ? 'bg-teal-600 hover:bg-teal-700' : 'hover:bg-gray-800'}`}
            title="Auto Rotate"
            data-testid="auto-rotate-btn"
            disabled={!viewer}
          >
            <RotateCw className="w-5 h-5" />
          </button>
          <button
            onClick={handleResetView}
            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
            title="Reset View"
            data-testid="reset-view-btn"
            disabled={!viewer}
          >
            <Move className="w-5 h-5" />
          </button>
          <button
            onClick={handleQualityChange}
            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
            title={`Switch to ${currentQuality === 'HD' ? 'SD' : 'HD'} Quality`}
            data-testid="quality-toggle-btn"
            disabled={!viewer}
          >
            <Layers className="w-5 h-5" />
          </button>
          <button
            onClick={handleToggleGyroscope}
            className={`p-2 rounded-lg transition-colors ${gyroscopeEnabled ? 'bg-blue-600 hover:bg-blue-700' : 'hover:bg-gray-800'}`}
            title="Toggle Gyroscope (Mobile)"
            data-testid="gyroscope-btn"
            disabled={!viewer}
          >
            <Smartphone className="w-5 h-5" />
          </button>
          {allPanoramas.length > 1 && (
            <button
              onClick={handleToggleGallery}
              className={`p-2 rounded-lg transition-colors ${showGallery ? 'bg-purple-600 hover:bg-purple-700' : 'hover:bg-gray-800'}`}
              title="Toggle Gallery"
              data-testid="gallery-btn"
              disabled={!viewer}
            >
              <Grid3x3 className="w-5 h-5" />
            </button>
          )}
          <button
            onClick={handleFullscreen}
            className="p-2 hover:bg-gray-800 rounded-lg transition-colors"
            title="Fullscreen"
            data-testid="fullscreen-btn"
            disabled={!viewer}
          >
            <Maximize2 className="w-5 h-5" />
          </button>
          <div className="w-px h-6 bg-gray-600 mx-2"></div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-red-600 rounded-lg transition-colors"
            title="Close (ESC)"
            data-testid="close-panorama-btn"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Viewer Container */}
      <div className="flex-1 relative">
        {isLoading && !error && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-900 z-10">
            <div className="text-center">
              <div className="w-16 h-16 border-4 border-teal-500 border-t-transparent rounded-full animate-spin mx-auto mb-4" />
              <p className="text-white text-lg">Loading panorama...</p>
              <p className="text-gray-400 text-sm mt-2">Please wait while we load the 360° view</p>
            </div>
          </div>
        )}
        
        {error && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-900 z-10">
            <div className="text-center max-w-md">
              <div className="text-red-500 text-4xl mb-4">⚠️</div>
              <p className="text-white text-lg mb-2">Failed to load panorama</p>
              <p className="text-gray-400 text-sm mb-6">{error}</p>
              <div className="flex gap-3 justify-center">
                <button
                  onClick={handleRetry}
                  className="px-6 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-lg transition-colors flex items-center gap-2"
                >
                  <RefreshCw className="w-4 h-4" />
                  Retry
                </button>
                <button
                  onClick={onClose}
                  className="px-6 py-2 bg-gray-600 hover:bg-gray-700 text-white rounded-lg transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

        <div 
          ref={containerRef} 
          className="w-full h-full"
          style={{ minHeight: '400px' }}
          data-testid="photo-sphere-container"
        />
      </div>

      {/* Instructions Footer */}
      <div className="bg-gray-900 text-gray-400 px-6 py-3 text-sm border-t border-gray-700">
        <div className="flex items-center justify-center gap-8 flex-wrap">
          <span>🖱️ Click and drag to look around</span>
          <span>🔍 Scroll to zoom</span>
          <span>⌨️ Use arrow keys to navigate</span>
          {gyroscopeEnabled && <span className="text-blue-400">📱 Gyroscope Active</span>}
          {allPanoramas.length > 1 && <span>🖼️ {allPanoramas.length} panoramas available</span>}
          <span>ESC Close viewer</span>
        </div>
      </div>
    </div>
  );
};

export default PhotoSphereViewer;
