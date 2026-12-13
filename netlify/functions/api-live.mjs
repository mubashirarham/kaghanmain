// Build-On-Demand Durable Edge API for Live Listings, Projects, Map Pins & Site Settings
// Served from Netlify's shared Durable Edge Cache (~15ms global response) and purged on demand
// whenever the Admin Panel edits Firestore via POST /.netlify/functions/revalidate.

import { cacheHeaders } from '@netlify/cache';
import {
    fetchSiteSettings,
    fetchSiteContent,
    fetchProjects,
    fetchProperties
} from '../lib/firestore.mjs';

export default async (req) => {
    const url = new URL(req.url);
    const includeContent = url.searchParams.get('content') === '1';

    try {
        const jobs = [
            fetchSiteSettings(),
            fetchProjects(true),
            fetchProperties(true),
            includeContent ? fetchSiteContent() : Promise.resolve(null)
        ];
        const [siteSettings, projects, properties, siteContent] = await Promise.all(jobs);

        const payload = {
            ok: true,
            ts: Date.now(),
            siteSettings: siteSettings || {},
            projects: Array.isArray(projects) ? projects : [],
            properties: Array.isArray(properties) ? properties : []
        };
        if (includeContent && siteContent) {
            payload.siteContent = siteContent;
        }

        const tags = ['kaghan-ssr', 'api-live', 'properties', 'projects', 'site-settings'];
        if (includeContent) tags.push('site-content');

        return new Response(JSON.stringify(payload), {
            status: 200,
            headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Cache-Control': 'public, max-age=60, stale-while-revalidate=600',
                ...cacheHeaders({
                    ttl: 300,
                    swr: 86400,
                    durable: true,
                    tags,
                    vary: { query: ['content'] }
                }),
                'X-Rendered-By': 'Kaghan-Netlify-Durable-API',
                'X-Content-Type-Options': 'nosniff'
            }
        });
    } catch (err) {
        console.error('[api-live] error:', err);
        return Response.json(
            { ok: false, error: 'Failed to build live dataset' },
            { status: 500, headers: { 'Cache-Control': 'no-store' } }
        );
    }
};

export const config = {
    path: ['/api/live-data', '/api/plot-pins'],
    method: ['GET', 'HEAD']
};
