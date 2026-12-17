import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SummaryCacheEntry {
    data: unknown;
    timestamp: number;
}

const SUMMARY_CACHE = new Map<string, SummaryCacheEntry>();
const IN_FLIGHT_SUMMARY = new Map<string, Promise<{ status: number; data: unknown }>>();
const FRESH_TTL_MS = 3_000;
const STALE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 100;

function setCacheEntry(key: string, data: unknown) {
    if (SUMMARY_CACHE.size >= MAX_CACHE_ENTRIES) {
        const firstKey = SUMMARY_CACHE.keys().next().value;
        if (firstKey) SUMMARY_CACHE.delete(firstKey);
    }
    SUMMARY_CACHE.set(key, { data, timestamp: Date.now() });
}

export async function GET(request: NextRequest) {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_access_token")?.value;

    if (!token) {
        return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const branchId = searchParams.get("branchId");
    const forceFresh = searchParams.get("fresh") === "1";

    // 🚀 THE FIX: Defensively strip trailing slashes AND any trailing "/api" to prevent double /api/api calls to Spring Boot!
    const rawBaseUrl = process.env.SPRING_API_BASE_URL || "";
    const springBaseUrl = rawBaseUrl.replace(/\/api\/?$/, "").replace(/\/$/, "");

    if (!springBaseUrl) {
        return NextResponse.json({ ok: false, message: "Server misconfiguration" }, { status: 500 });
    }

    const cacheKey = `${token}:${branchId ?? "all"}`;
    const cached = SUMMARY_CACHE.get(cacheKey);
    const now = Date.now();

    if (!forceFresh && cached && now - cached.timestamp < FRESH_TTL_MS) {
        return NextResponse.json(cached.data);
    }

    // Now this will correctly resolve to http://localhost:8080/api/consolidators/summary every single time!
    const targetUrl = new URL(`${springBaseUrl}/api/consolidators/summary`);
    if (branchId) {
        targetUrl.searchParams.append("branchId", branchId);
    }

    try {
        let pending = IN_FLIGHT_SUMMARY.get(cacheKey);
        if (!pending) {
            pending = (async () => {
                const springRes = await fetch(targetUrl.toString(), {
                    method: "GET",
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
                IN_FLIGHT_SUMMARY.delete(cacheKey);
            });

            IN_FLIGHT_SUMMARY.set(cacheKey, pending);
        }

        const result = await pending;
        if (request.signal.aborted) {
            return new NextResponse(null, { status: 499 });
        }

        if (result.status !== 200) {
            if (result.status === 429 && cached && Date.now() - cached.timestamp < STALE_TTL_MS) {
                return NextResponse.json(cached.data);
            }
            console.error(`Spring Boot returned ${result.status} for ${targetUrl.toString()}`);
            return NextResponse.json({ ok: false }, { status: result.status });
        }

        return NextResponse.json(result.data);

    } catch (error) {
        if (request.signal.aborted || (error instanceof Error && error.name === "AbortError")) {
            return new NextResponse(null, { status: 499 });
        }
        if (cached && Date.now() - cached.timestamp < STALE_TTL_MS) {
            return NextResponse.json(cached.data);
        }
        console.error("Next.js Proxy Fetch Error:", error);
        return NextResponse.json({ ok: false, message: "Failed to reach Spring Boot" }, { status: 502 });
    }
}