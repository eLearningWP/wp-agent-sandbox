import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveProfile } from '../src/config.js';
import { wpConfigSource } from '../src/providers/native.js';

test( 'writes a SQLite wp-config with the sandbox URL and manifest constants', () => {
	const source = wpConfigSource( {
		url: 'http://127.0.0.1:8890',
		paths: { database: '/state/database', debugLog: '/state/debug.log' },
		salts: { AUTH_KEY: 'k' },
		constants: { SCRIPT_DEBUG: true, MY_LIMIT: 3, MY_LABEL: "it's" },
	} );
	assert.match( source, /define\( 'DB_DIR', '\/state\/database\/' \)/ );
	assert.match( source, /define\( 'WP_HOME', 'http:\/\/127\.0\.0\.1:8890' \)/ );
	assert.match( source, /define\( 'SCRIPT_DEBUG', true \)/ );
	assert.match( source, /define\( 'MY_LIMIT', 3 \)/ );
	assert.match( source, /define\( 'MY_LABEL', 'it\\'s' \)/ );
	assert.match( source, /require_once ABSPATH \. 'wp-settings\.php';/ );
} );

test( 'native profile lists merge through extends and stay unset when no layer defines them', () => {
	const config = {
		profiles: {
			base: { wpEnv: { seed: [ [ 'plugin', 'activate', 'a' ] ] }, native: { httpChecks: [ '/' ] } },
			child: { extends: [ 'base' ], native: { httpChecks: [ '/wp-json/' ] } },
		},
	};
	const profile = resolveProfile( config, 'child' );
	assert.deepEqual( profile.native.httpChecks, [ '/', '/wp-json/' ] );
	assert.equal( profile.native.seed, undefined );
	assert.deepEqual( profile.wpEnv.seed, [ [ 'plugin', 'activate', 'a' ] ] );
} );
