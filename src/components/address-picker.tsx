"use client";

import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, MapPin, Search } from "lucide-react";
import { DeliveryMap } from "./delivery-map";
import { branchCoordinates } from "@/lib/locations";
import { mapsRequest } from "@/lib/maps-client";
import {
  routeSummary,
  type AddressResult,
  type MapPoint,
  type RoadRoute,
} from "@/lib/maps";
import type { Branch } from "@/lib/types";

export function AddressPicker({
  branch,
  value,
  onChange,
  address,
  onAddressChange,
  onDistrictChange,
}: {
  branch?: Branch;
  value: MapPoint | null;
  onChange: (point: MapPoint | null) => void;
  address: string;
  onAddressChange: (address: string) => void;
  onDistrictChange: (district: string) => void;
}) {
  const [enabled, setEnabled] = useState<boolean | null>(null),
    [busy, setBusy] = useState(false);
  const [results, setResults] = useState<AddressResult[]>([]),
    [error, setError] = useState("");
  const [route, setRoute] = useState<{
    key: string;
    value?: RoadRoute;
    error?: string;
  } | null>(null);
  const request = useRef(0),
    abort = useRef<AbortController | null>(null);
  const pickup = branchCoordinates(branch);
  const key = `${pickup?.latitude},${pickup?.longitude}:${value?.latitude},${value?.longitude}`;
  const current = route?.key === key ? route : null;
  useEffect(() => {
    const controller = new AbortController();
    mapsRequest<{ enabled: boolean }>({ action: "config" }, controller.signal)
      .then((r) => setEnabled(r.enabled))
      .catch(() => {
        if (!controller.signal.aborted) setEnabled(false);
      });
    return () => {
      controller.abort();
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!enabled || !pickup || !value) return;
    const controller = new AbortController();
    // Wait for a dropped/dragged pin to settle; never route on every drag frame.
    const timer = setTimeout(() => {
      mapsRequest<{ route: RoadRoute }>(
        { action: "route", start: pickup, end: value },
        controller.signal,
      )
        .then((r) => setRoute({ key, value: r.route }))
        .catch((e) => {
          if (!controller.signal.aborted) setRoute({ key, error: e.message });
        });
    }, 500);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);

  async function search() {
    if (address.trim().length < 3) {
      setError("Enter a full address, street or district to search.");
      return;
    }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const version = ++request.current;
    setBusy(true);
    setError("");
    setResults([]);
    try {
      const r = await mapsRequest<{ results: AddressResult[] }>(
        { action: "search", query: address, near: pickup },
        controller.signal,
      );
      if (request.current !== version) return;
      setResults(r.results);
      if (!r.results.length)
        setError(
          "No address found. Try the street and city, or drop a pin below.",
        );
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (request.current === version) setBusy(false);
    }
  }
  function choose(result: AddressResult) {
    ++request.current;
    abort.current?.abort();
    setBusy(false);
    setError("");
    setResults([]);
    onChange({ latitude: result.latitude, longitude: result.longitude });
    onAddressChange(result.address);
    if (result.district) onDistrictChange(result.district);
  }
  async function addressAtPin() {
    if (!value) return;
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    const version = ++request.current;
    setBusy(true);
    setError("");
    setResults([]);
    try {
      const r = await mapsRequest<{ results: AddressResult[] }>(
        { action: "reverse", point: value },
        controller.signal,
      );
      if (request.current !== version) return;
      const result = r.results[0];
      if (!result) {
        setError(
          "No street address found here. Keep the pin and type the address above.",
        );
        return;
      }
      // Preserve the chosen entrance pin; reverse geocoding can return a point
      // on a nearby building or road rather than that exact entrance.
      onAddressChange(result.address);
      if (result.district) onDistrictChange(result.district);
    } catch (e) {
      if (!controller.signal.aborted) setError((e as Error).message);
    } finally {
      if (request.current === version) setBusy(false);
    }
  }
  return (
    <div className="address-picker">
      <label htmlFor="delivery-address">Full delivery address</label>
      <div className="address-search">
        <input
          id="delivery-address"
          name="address"
          autoComplete="street-address"
          placeholder="Building, street, district and city"
          value={address}
          maxLength={500}
          required
          onChange={(e) => {
            onAddressChange(e.target.value);
            setResults([]);
            ++request.current;
            abort.current?.abort();
            setBusy(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (enabled) void search();
            }
          }}
        />
        <button
          type="button"
          className="btn"
          disabled={busy || !enabled}
          onClick={() => void search()}
        >
          {busy ? (
            <LoaderCircle size={17} className="spin" />
          ) : (
            <Search size={17} />
          )}{" "}
          Search map
        </button>
      </div>
      <p className="map-notice">
        Search the address, or tap the map to drop a delivery pin. Add the
        apartment or unit to the address.
      </p>
      {enabled === false && (
        <p className="map-setup-note">
          Address search is unavailable. Type the full address and place a pin
          below.
        </p>
      )}
      {error && (
        <p className="map-error" role="alert">
          {error}
        </p>
      )}
      {!!results.length && (
        <ul className="address-results" aria-label="Address search results">
          {results.map((r, i) => (
            <li key={`${r.latitude}:${r.longitude}:${i}`}>
              <button type="button" onClick={() => choose(r)}>
                <MapPin size={18} />
                <span>{r.address}</span>
                <span className="choose-address">Choose</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {pickup && (
        <DeliveryMap
          pickup={pickup}
          destination={value}
          route={current?.value}
          onPick={(p) => {
            ++request.current;
            abort.current?.abort();
            setResults([]);
            setBusy(false);
            setError("");
            onChange(p);
          }}
          label="Choose the customer delivery pin"
        />
      )}
      <div className={`pin-status ${value ? "selected" : ""}`} role="status">
        {value ? (
          <>
            <Check size={17} />
            <span>
              Delivery pin selected{" "}
              <small>
                {value.latitude.toFixed(6)}, {value.longitude.toFixed(6)}
              </small>
            </span>
            <button type="button" onClick={() => onChange(null)}>
              Clear pin
            </button>
          </>
        ) : (
          <>
            <MapPin size={17} />
            <span>Place a delivery pin before publishing.</span>
          </>
        )}
      </div>
      {enabled && value && (
        <button
          className="btn pin-address-button"
          type="button"
          disabled={busy}
          onClick={() => void addressAtPin()}
        >
          {busy ? (
            <LoaderCircle size={16} className="spin" />
          ) : (
            <MapPin size={16} />
          )}{" "}
          Fill address from pin
        </button>
      )}
      {current?.value && (
        <p className="map-route-estimate">
          {routeSummary(current.value)} drive from pickup · estimate without
          live traffic{" "}
          <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">
            Geoapify
          </a>
        </p>
      )}
      {current?.error && (
        <p className="map-notice" role="status">
          {current.error}
        </p>
      )}
      <p className="map-notice">
        Check the entrance carefully. The selected pin is the driver’s
        destination.
      </p>
      {enabled && (
        <p className="map-attribution">
          Address searches and road routes use{" "}
          <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">
            Geoapify
          </a>
          .
        </p>
      )}
    </div>
  );
}
