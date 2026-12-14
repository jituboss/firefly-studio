import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArrowLeft, ExternalLink, MapPin } from 'lucide-react';
import { getSession } from '@/server/auth/session';
import { getActiveConnection, readFailure } from '@/server/firefly/api';
import { getTags } from '@/server/firefly/queries';
import { Card, CardContent } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { ErrorState } from '@/components/error-state';
import { classifyError } from '@/lib/error-taxonomy';

export const metadata: Metadata = { title: 'Tag map' };

/**
 * E12-05 — where geotagged tags are, relative to each other.
 *
 * There is deliberately no map underneath: tiles would mean loosening the
 * content security policy and telling a third party where your money was
 * spent. Each place links out to OpenStreetMap, which you open if you want to.
 */
export default async function TagMapPage() {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  if (!(await getActiveConnection())) redirect('/onboarding');

  const places = (await getTags({ limit: 500 })).data.flatMap(({ attributes: a }) =>
    a.latitude === null || a.longitude === null
      ? []
      : [{ name: a.tag, lat: a.latitude, lon: a.longitude }],
  );

  // Frame the points, with a floor so that a single place is not stretched.
  const lats = places.map((place) => place.lat);
  const lons = places.map((place) => place.lon);
  const middle = (list: number[]) => (Math.max(...list) + Math.min(...list)) / 2;
  const span = Math.max(
    0.02,
    Math.max(...lats) - Math.min(...lats),
    (Math.max(...lons) - Math.min(...lons)) / 2,
  );
  const x = (lon: number) => 100 + ((lon - middle(lons)) / span) * 90;
  const y = (lat: number) => 50 - ((lat - middle(lats)) / span) * 90;

  return (
    <div className="mx-auto w-full max-w-4xl min-w-0 space-y-6">
      <header className="space-y-1">
        <Link
          href="/tags"
          className="text-muted-foreground hover:text-foreground inline-flex min-h-8 items-center gap-1 text-xs"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Tags
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">Tag map</h1>
      </header>

      {places.length === 0 ? (
        readFailure() ? (
          <ErrorState kind={classifyError(readFailure())} />
        ) : (
          <EmptyState
            icon={MapPin}
            title="No tag has a location yet"
            description="Give a tag a latitude and longitude and it appears here."
          />
        )
      ) : (
        <>
          <Card>
            <CardContent className="p-4">
              <svg
                viewBox="0 0 200 100"
                className="text-primary h-auto w-full"
                role="img"
                aria-label={`${places.length} tagged places, north at the top`}
              >
                {places.map((place) => (
                  <a key={place.name} href={`/tags/${encodeURIComponent(place.name)}`}>
                    <circle cx={x(place.lon)} cy={y(place.lat)} r="1.5" fill="currentColor">
                      <title>{place.name}</title>
                    </circle>
                  </a>
                ))}
              </svg>
              <p className="text-muted-foreground text-xs">
                Positions only, north at the top. No map tiles are loaded.
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-0">
              <ul className="divide-border divide-y">
                {places.map((place) => (
                  <li
                    key={place.name}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <Link
                      href={`/tags/${encodeURIComponent(place.name)}`}
                      className="truncate text-sm font-medium hover:underline"
                    >
                      {place.name}
                    </Link>
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${place.lat}&mlon=${place.lon}#map=14/${place.lat}/${place.lon}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-muted-foreground hover:text-foreground inline-flex shrink-0 items-center gap-1 text-xs"
                    >
                      OpenStreetMap
                      <ExternalLink className="size-3" aria-hidden="true" />
                    </a>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
