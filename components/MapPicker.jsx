"use client";
import { useEffect, useRef, useState } from "react";
import { Loader } from "@googlemaps/js-api-loader";

// Google Map with a draggable pin and a place search box.
// Dropping the pin reverse-geocodes it and offers the city, state, PIN and area to the form.
export default function MapPicker({ center, value, onPin, onAddress }) {
  const box = useRef(null), search = useRef(null);
  const [state, setState] = useState("loading");
  const key = process.env.NEXT_PUBLIC_GOOGLE_MAPS_API_KEY;
  useEffect(() => {
    if (!key) { setState("nokey"); return; }
    let marker, map, geocoder;
    const loader = new Loader({ apiKey: key, version: "weekly", libraries: ["places", "marker"] });
    loader.load().then((google) => {
      const start = value || center;
      map = new google.maps.Map(box.current, { center: start, zoom: 17, mapTypeControl: false, streetViewControl: false, fullscreenControl: false, mapId: "ISW_PROPOSAL" });
      marker = new google.maps.marker.AdvancedMarkerElement({ map, position: start, gmpDraggable: true, title: "Drag to your building" });
      geocoder = new google.maps.Geocoder();
      const set = (pos) => {
        const p = { lat: pos.lat(), lng: pos.lng() };
        onPin(p);
        geocoder.geocode({ location: p }).then(({ results }) => {
          const comp = (t) => results[0]?.address_components.find((c) => c.types.includes(t))?.long_name || "";
          onAddress({ city: comp("locality") || comp("administrative_area_level_3"), state: comp("administrative_area_level_1"), pin: comp("postal_code"), location: [comp("sublocality_level_2"), comp("sublocality_level_1")].filter(Boolean).join(", "), formatted: results[0]?.formatted_address || "" });
        }).catch(() => {});
      };
      marker.addListener("dragend", () => set(marker.position instanceof google.maps.LatLng ? marker.position : new google.maps.LatLng(marker.position)));
      map.addListener("click", (e) => { marker.position = e.latLng; set(e.latLng); });
      const ac = new google.maps.places.Autocomplete(search.current, { componentRestrictions: { country: "in" }, fields: ["geometry"] });
      ac.addListener("place_changed", () => { const g = ac.getPlace().geometry; if (!g) return; map.setCenter(g.location); map.setZoom(18); marker.position = g.location; set(g.location); });
      setState("ready");
    }).catch(() => setState("error"));
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="mapbox">
      <label className="fl">Find your building<input ref={search} type="text" placeholder="Search a building or area" disabled={state !== "ready"} /></label>
      <div className="map" ref={box} role="application" aria-label="Map: drag the pin to your building" />
      <span className="mapnote">
        {state === "nokey" && "Map unavailable: set NEXT_PUBLIC_GOOGLE_MAPS_API_KEY."}
        {state === "error" && "The map could not load. You can still accept without a pin."}
        {state === "ready" && (value ? `Pin set at ${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}. Drag it to adjust.` : "Drag the pin, or tap the map, to mark your building.")}
        {state === "loading" && "Loading map…"}
      </span>
    </div>
  );
}
