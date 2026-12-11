import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchFollowingRedirects } from '../src/providers/playground.js';

function reply( status, headers = {}, cookies = [] ) {
	const result = new Headers( headers );
	result.getSetCookie = () => cookies;
	return { status, headers: result };
}

test( 'follows a login redirect and sends back the cookie it set', async () => {
	const seen = [];
	const fetchImpl = async ( url, options ) => {
		seen.push( { url: url.href, cookie: options.headers.cookie } );
		if ( ! options.headers.cookie ) {
			return reply( 302, { location: '/wp-json/demo/v1/ping' }, [ 'wordpress_auth=abc; path=/; HttpOnly' ] );
		}
		return reply( 200 );
	};
	const response = await fetchFollowingRedirects( 'http://127.0.0.1:9400/wp-json/demo/v1/ping', { fetch: fetchImpl } );
	assert.equal( response.status, 200 );
	assert.deepEqual( seen, [
		{ url: 'http://127.0.0.1:9400/wp-json/demo/v1/ping', cookie: undefined },
		{ url: 'http://127.0.0.1:9400/wp-json/demo/v1/ping', cookie: 'wordpress_auth=abc' },
	] );
} );

test( 'returns the final error response and stops redirect loops', async () => {
	const notFound = await fetchFollowingRedirects( 'http://127.0.0.1:9400/missing', { fetch: async () => reply( 404 ) } );
	assert.equal( notFound.status, 404 );
	await assert.rejects(
		fetchFollowingRedirects( 'http://127.0.0.1:9400/', { fetch: async () => reply( 302, { location: '/' } ), maxRedirects: 3 } ),
		/Too many redirects/
	);
} );
