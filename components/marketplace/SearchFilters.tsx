"use client";

import { useQuery } from "convex/react";
import { makeFunctionReference } from "convex/server";
import { X } from "@/components/icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cityAreas, zoneCities, zoneForArea, type TravelZone } from "@/components/booking/booking-shared";
import type { Id } from "@/convex/_generated/dataModel";

export type SearchFilterValues = { city: string; area: string; availability: string; language: string; gender: string };
export const NO_FILTERS: SearchFilterValues = { city: "", area: "", availability: "", language: "", gender: "" };

// By name: the generated `api` type is at TypeScript's depth limit (TS2589)
const zonesRef = makeFunctionReference<"query", Record<string, never>, TravelZone[]>("travelZones:listZones");

const ANY = "any";
const triggerClass = "h-10 w-auto min-w-[9rem] gap-2 rounded-full border-rh-ink/10 bg-white px-4 text-sm text-rh-ink focus:ring-rh-ink/10";

/** The search arguments for these filters (marketplace/search.searchPhysiotherapists). */
export function filterArgs(values: SearchFilterValues, zones: TravelZone[] | undefined) {
    let zoneIds: Id<"travelZones">[] | undefined;
    if (values.city && zones) {
        const zone = values.area ? zoneForArea(zones, values.city, values.area) : null;
        zoneIds = zone ? [zone.id] : zones.filter((z) => z.city === values.city).map((z) => z.id);
    }
    return {
        ...(zoneIds ? { zoneIds } : {}),
        ...(values.availability ? { availability: values.availability } : {}),
        ...(values.language ? { language: values.language } : {}),
        ...(values.gender === "female" || values.gender === "male" ? { gender: values.gender } : {}),
    };
}

export function useTravelZones() {
    return useQuery(zonesRef, {});
}

function FilterSelect({
    label,
    value,
    onChange,
    anyLabel,
    options,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    anyLabel: string;
    options: { value: string; label: string }[];
}) {
    return (
        <Select value={value || ANY} onValueChange={(next) => onChange(next === ANY ? "" : next)}>
            <SelectTrigger aria-label={label} className={triggerClass}>
                <SelectValue placeholder={anyLabel} />
            </SelectTrigger>
            <SelectContent>
                <SelectItem value={ANY}>{anyLabel}</SelectItem>
                {options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                        {o.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

/** Find a Physio: home-visit area, when they work, language and the physio's gender. Not remembered between visits. */
export function SearchFilters({
    values,
    onChange,
    zones,
    languages,
}: {
    values: SearchFilterValues;
    onChange: (next: SearchFilterValues) => void;
    zones: TravelZone[] | undefined;
    languages: string[];
}) {
    const set = (patch: Partial<SearchFilterValues>) => onChange({ ...values, ...patch });
    const cities = zoneCities(zones);
    const active = Object.values(values).some(Boolean);
    return (
        <div className="mb-6 flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
            {cities.length > 0 && (
                <FilterSelect
                    label="Home visits in"
                    value={values.city}
                    onChange={(city) => set({ city, area: "" })}
                    anyLabel="Home visits: anywhere"
                    options={cities.map((c) => ({ value: c, label: `Home visits in ${c}` }))}
                />
            )}
            {values.city && (
                <FilterSelect
                    label="Area"
                    value={values.area}
                    onChange={(area) => set({ area })}
                    anyLabel={`All of ${values.city}`}
                    options={cityAreas(zones, values.city).map((a) => ({ value: a, label: a }))}
                />
            )}
            <FilterSelect
                label="When they work"
                value={values.availability}
                onChange={(availability) => set({ availability })}
                anyLabel="Any time"
                options={[
                    { value: "morning", label: "Mornings" },
                    { value: "evening", label: "Evenings (after 5pm)" },
                    { value: "weekend", label: "Weekends" },
                ]}
            />
            {languages.length > 0 && (
                <FilterSelect
                    label="Language"
                    value={values.language}
                    onChange={(language) => set({ language })}
                    anyLabel="Any language"
                    options={languages.map((l) => ({ value: l, label: `Speaks ${l}` }))}
                />
            )}
            <FilterSelect
                label="Physiotherapist"
                value={values.gender}
                onChange={(gender) => set({ gender })}
                anyLabel="Any physiotherapist"
                options={[
                    { value: "female", label: "Female physiotherapist" },
                    { value: "male", label: "Male physiotherapist" },
                ]}
            />
            {active && (
                <button
                    type="button"
                    onClick={() => onChange(NO_FILTERS)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-sm font-medium text-rh-ink/60 transition-colors hover:text-rh-ink"
                >
                    <X className="h-3.5 w-3.5" /> Clear filters
                </button>
            )}
        </div>
    );
}
