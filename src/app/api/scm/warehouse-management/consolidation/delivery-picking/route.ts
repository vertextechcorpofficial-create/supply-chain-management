import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ConsolidatorCacheEntry {
    data: unknown;
    timestamp: number;
}

const CONSOLIDATOR_CACHE = new Map<string, ConsolidatorCacheEntry>();
const IN_FLIGHT_REQUESTS = new Map<string, Promise<{ status: number; data: unknown }>>();
const FRESH_TTL_MS = 3_000;
const STALE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 200;

function setCacheEntry(key: string, data: unknown) {
    if (CONSOLIDATOR_CACHE.size >= MAX_CACHE_ENTRIES) {
        const firstKey = CONSOLIDATOR_CACHE.keys().next().value;
        if (firstKey) CONSOLIDATOR_CACHE.delete(firstKey);
    }
    CONSOLIDATOR_CACHE.set(key, { data, timestamp: Date.now() });
}

export async function GET(req: NextRequest) {
    const cookieStore = await cookies();
    // 🚀 Ensure this matches the cookie name used during login
    const token = cookieStore.get("vos_access_token")?.value;

    if (!token) return NextResponse.json({ ok: false }, { status: 401 });

    const springBaseUrl = process.env.SPRING_API_BASE_URL?.replace(/\/$/, "");
    const { searchParams } = new URL(req.url);
    const forceFresh = searchParams.get("fresh") === "1";

    // 🎯 Target Spring Boot Endpoint
    const targetUrl = new URL(`${springBaseUrl}/api/consolidators`);

    // Forward business query params only (exclude cache-buster _t and fresh flag)
    searchParams.forEach((value, key) => {
        if (key !== "_t" && key !== "fresh") {
            targetUrl.searchParams.set(key, value);
        }
    });
    targetUrl.searchParams.sort();

    const cacheKey = `${token}:${targetUrl.searchParams.toString()}`;
    const cached = CONSOLIDATOR_CACHE.get(cacheKey);
    const now = Date.now();

    if (!forceFresh && cached && now - cached.timestamp < FRESH_TTL_MS) {
        return NextResponse.json(cached.data);
    }

    try {
        let pending = IN_FLIGHT_REQUESTS.get(cacheKey);
        if (!pending) {
            pending = (async () => {
                const springRes = await fetch(targetUrl.toString(), {
                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": "application/json"
                    },
                    cache: "no-store",
                });

                if (!springRes.ok) {
                    return { status: springRes.status, data: null };
                }

                const json = await springRes.json();
                setCacheEntry(cacheKey, json);
                return { status: 200, data: json };
            })().finally(() => {
                IN_FLIGHT_REQUESTS.delete(cacheKey);
            });

            IN_FLIGHT_REQUESTS.set(cacheKey, pending);
        }

        const result = await pending;
        if (req.signal.aborted) {
            return new NextResponse(null, { status: 499 });
        }

        if (result.status !== 200) {
            if (result.status === 429 && cached && Date.now() - cached.timestamp < STALE_TTL_MS) {
                return NextResponse.json(cached.data);
            }
            console.error(`❌ SPRING ERROR: ${result.status}`);
            return NextResponse.json({ ok: false }, { status: result.status });
        }

        return NextResponse.json(result.data);

    } catch (err: unknown) {
        if (req.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
            return new NextResponse(null, { status: 499 });
        }
        if (cached && Date.now() - cached.timestamp < STALE_TTL_MS) {
            return NextResponse.json(cached.data);
        }
        const message = err instanceof Error ? err.message : String(err);
        console.error(`🚨 GATEWAY ERROR: ${message}`);
        return NextResponse.json({ ok: false, error: "Gateway Timeout/Error" }, { status: 502 });
    }
}
