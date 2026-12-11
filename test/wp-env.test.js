import assert from 'node:assert/strict';
import test from 'node:test';

import {
	bundledThemePruneScript,
	normalizeStatus,
	parsePruneOutput,
	resolveWordPressVersion,
	themeSourceSlug,
	wpEnvCore,
} from '../src/providers/wp-env.js';

test( 'normalizes wp-env JSON status for agents', () => {
	const status = normalizeStatus(
		{
			id: 'example-a1b2c3',
			port: 9012,
			profileName: 'minimal',
			projectRoot: '/tmp/example',
			profile: { subsites: [ 'alpha/', 'beta/' ] },
			paths: { root: '/tmp/state' },
		},
		{
			status: 'running',
			runtime: 'docker',
			urls: { development: 'http://localhost:9012' },
			ports: { development: 9012 },
		}
	);

	assert.equal( status.url, 'http://localhost:9012' );
	assert.equal( status.adminUrl, 'http://localhost:9012/wp-admin/' );
	assert.deepEqual( status.subsites, [
		'http://localhost:9012/alpha/',
		'http://localhost:9012/beta/',
	] );
	assert.equal( status.wpEnv.runtime, 'docker' );
} );

test( 'maps release versions to the official package and other refs to Git', () => {
	assert.equal( wpEnvCore( '7.2' ), 'https://downloads.wordpress.org/release/wordpress-7.2.zip' );
	assert.equal( wpEnvCore( '6.8.3' ), 'https://downloads.wordpress.org/release/wordpress-6.8.3.zip' );
	assert.equal( wpEnvCore( '7.3-RC1' ), 'https://downloads.wordpress.org/release/wordpress-7.3-RC1.zip' );
	assert.equal( wpEnvCore( '6.8-branch' ), 'WordPress/WordPress#6.8-branch' );
} );

test( 'resolves latest through the WordPress.org version API and keeps pinned versions', async () => {
	const fetchLatest = async () => ( { ok: true, json: async () => ( { offers: [ { version: '7.2' } ] } ) } );
	assert.equal( await resolveWordPressVersion( 'latest', fetchLatest ), '7.2' );
	assert.equal( await resolveWordPressVersion( undefined, fetchLatest ), '7.2' );
	assert.equal( await resolveWordPressVersion( '6.8', () => assert.fail( 'no network for pinned versions' ) ), '6.8' );
	await assert.rejects( resolveWordPressVersion( 'latest', async () => ( { ok: false, status: 503 } ) ), /HTTP 503/ );
} );

test( 'derives directory names of manifest theme sources', () => {
	assert.equal( themeSourceSlug( 'https://downloads.wordpress.org/theme/twentytwentyfour.1.3.zip' ), 'twentytwentyfour' );
	assert.equal( themeSourceSlug( 'WordPress/twentytwentyone#main' ), 'twentytwentyone' );
	assert.equal( themeSourceSlug( './themes/custom/' ), 'custom' );
} );

test( 'builds the bundled-theme prune script and reads its marker line', () => {
	const script = bundledThemePruneScript( [ "it's" ] );
	assert.match( script, /json_decode\( '\["it\\'s"\]', true \)/ );
	assert.match( script, /WP_DEFAULT_THEME/ );
	assert.deepEqual(
		parsePruneOutput( 'ℹ Starting\nWP_AGENT_SANDBOX_PRUNE:["twentyten","twentytwentyfive"]\n✔ Ran' ),
		[ 'twentyten', 'twentytwentyfive' ]
	);
	assert.throws( () => parsePruneOutput( 'nothing' ), /bundled theme list/ );
} );
