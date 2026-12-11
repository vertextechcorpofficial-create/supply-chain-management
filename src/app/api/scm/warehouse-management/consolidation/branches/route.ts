import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface BranchCacheEntry {
    data: unknown[];
    timestamp: number;
}

const BRANCH_CACHE = new Map<string, BranchCacheEntry>();
const IN_FLIGHT_BRANCHES = new Map<string, Promise<{ status: number; data: unknown[] }>>();
const FRESH_TTL_MS = 60_000;
const STALE_TTL_MS = 300_000;
const MAX_CACHE_ENTRIES = 100;

function setCacheEntry(key: string, data: unknown[]) {
    if (BRANCH_CACHE.size >= MAX_CACHE_ENTRIES) {
        const firstKey = BRANCH_CACHE.keys().next().value;
        if (firstKey) BRANCH_CACHE.delete(firstKey);
    }
    BRANCH_CACHE.set(key, { data, timestamp: Date.now() });
}

/**
 * 🚀 GET: Fetch Real Branches from Spring Boot
 * Proxies the request and attaches the 'vos_access_token' for authorization.
 */
export async function GET(req: NextRequest) {
    const cookieStore = await cookies();
    const token = cookieStore.get("vos_access_token")?.value;

    // 🛑 401 if the user isn't logged in
    if (!token) {
        return NextResponse.json({ ok: false, message: "Unauthorized" }, { status: 401 });
    }

    const forceFresh = req.nextUrl.searchParams.get("fresh") === "1";
    const cached = BRANCH_CACHE.get(token);
    const now = Date.now();

    if (!forceFresh && cached && now - cached.timestamp < FRESH_TTL_MS) {
        return NextResponse.json(cached.data);
    }

    const springBaseUrl = process.env.SPRING_API_BASE_URL?.replace(/\/$/, "");
    const targetUrl = `${springBaseUrl}/api/branches`;

    try {
        let pending = IN_FLIGHT_BRANCHES.get(token);
        if (!pending) {
            pending = (async () => {
                const springRes = await fetch(targetUrl, {
                    method: "GET",
                    headers: {
                        "Authorization": `Bearer ${token}`,
                        "Content-Type": "application/json"
                    },
                    cache: "no-store",
                });

                if (!springRes.ok) {
                    return { status: springRes.status, data: [] };
                }

                const json = await springRes.json();
                const list = Array.isArray(json) ? json : [];
                setCacheEntry(token, list);
                return { status: 200, data: list };
            })().finally(() => {
                IN_FLIGHT_BRANCHES.delete(token);
            });

            IN_FLIGHT_BRANCHES.set(token, pending);
        }

        const result = await pending;
        if (req.signal.aborted) {
            return new NextResponse(null, { status: 499 });
        }

        if (result.status !== 200) {
            if (result.status === 429 && cached && Date.now() - cached.timestamp < STALE_TTL_MS) {
                return NextResponse.json(cached.data);
            }
            console.error(`Spring Boot Branch Fetch Failed: ${result.status}`);
            return NextResponse.json([], { status: result.status });
        }

        return NextResponse.json(result.data);
    } catch (err) {
        if (req.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
            return new NextResponse(null, { status: 499 });
        }
        if (cached && Date.now() - cached.timestamp < STALE_TTL_MS) {
            return NextResponse.json(cached.data);
        }
        console.error("BFF Branch Route Error:", err);
        return NextResponse.json([], { status: 502 });
    }
}
