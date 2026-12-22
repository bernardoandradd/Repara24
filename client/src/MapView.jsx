import { useEffect } from 'react';
import { MapContainer, Marker, TileLayer, Circle, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';

const pinIcon = L.divIcon({
  className: 'map-pin',
  html: '<span></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

const jobIcon = L.divIcon({
  className: 'map-pin job',
  html: '<span></span>',
  iconSize: [18, 18],
  iconAnchor: [9, 9],
});

function ClickCatcher({ onPick }) {
  useMapEvents({
    click(event) {
      onPick?.(event.latlng.lat, event.latlng.lng);
    },
  });
  return null;
}

function Recenter({ lat, lng }) {
  const map = useMap();
  useEffect(() => {
    if (lat && lng) map.setView([lat, lng], map.getZoom());
  }, [lat, lng, map]);
  return null;
}

export default function MapView({
  center = [20.6695, -100.3408],
  zoom = 13,
  marker,
  markers = [],
  radiusKm,
  onPick,
  height = 280,
}) {
  return (
    <div className="map-wrap" style={{ height }}>
      <MapContainer center={center} zoom={zoom} scrollWheelZoom className="map">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {onPick ? <ClickCatcher onPick={onPick} /> : null}
        {marker ? <Marker position={marker} icon={pinIcon} /> : null}
        {marker ? <Recenter lat={marker[0]} lng={marker[1]} /> : null}
        {radiusKm && marker ? (
          <Circle center={marker} radius={radiusKm * 1000} pathOptions={{ color: '#FF2E7E', weight: 1, fillOpacity: 0.08 }} />
        ) : null}
        {markers.map((item) => (
          <Marker
            key={item.id}
            position={[item.lat, item.lng]}
            icon={jobIcon}
            eventHandlers={{ click: () => item.onClick?.() }}
          />
        ))}
      </MapContainer>
    </div>
  );
}
