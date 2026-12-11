import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { resolveProfile } from '../src/config.js';
import { findAvailablePort } from '../src/port.js';
import { isAlive, isSandboxProcess, processStartTime, stopSandboxProcess } from '../src/process.js';
import { assertDownloadKind, cacheName, routerSource, wpConfigSource } from '../src/providers/native.js';
import { isReleaseVersion } from '../src/providers/wp-env.js';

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

test( 'cache names keep URLs with the same file name apart', () => {
	const a = cacheName( 'https://example.com/1.0/plugin.zip' );
	const b = cacheName( 'https://example.com/2.0/plugin.zip' );
	const c = cacheName( 'https://example.com/1.0/plugin.zip?ref=main' );
	assert.match( a, /^sources\/[0-9a-f]{16}-plugin\.zip$/ );
	assert.notEqual( a, b );
	assert.notEqual( a, c );
	assert.equal( a, cacheName( 'https://example.com/1.0/plugin.zip' ) );
} );

test( 'rejects downloads that are not the expected archive', () => {
	const html = Buffer.from( '<!DOCTYPE html>' );
	assert.throws( () => assertDownloadKind( html, 'https://example.com/plugin.zip' ), /not a zip/ );
	assert.throws( () => assertDownloadKind( html, 'https://example.com/wp-cli.phar' ), /not a PHP archive/ );
	assertDownloadKind( Buffer.from( [ 0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0 ] ), 'https://example.com/plugin.zip' );
	assertDownloadKind( Buffer.from( '#!/usr/bin/env php' ), 'https://example.com/wp-cli.phar' );
} );

test( 'only release numbers are installable from release packages', () => {
	assert.ok( isReleaseVersion( '7.2' ) );
	assert.ok( isReleaseVersion( '7.3-RC1' ) );
	assert.ok( ! isReleaseVersion( '6.8-branch' ) );
	assert.ok( ! isReleaseVersion( undefined ) );
} );

test( 'a reused pid is not treated as the sandbox server', async () => {
	const child = spawn( process.execPath, [ '-e', 'setTimeout( () => {}, 30000 )' ], { stdio: 'ignore' } );
	try {
		const pidStartTime = await processStartTime( child.pid );
		assert.ok( pidStartTime );
		assert.equal( await isSandboxProcess( { pid: child.pid, pidStartTime } ), true );
		const stranger = { pid: child.pid, pidStartTime: `${ pidStartTime }0` };
		assert.equal( await isSandboxProcess( stranger ), false );
		await stopSandboxProcess( stranger );
		assert.equal( isAlive( child.pid ), true, 'a process that is not ours must survive stop' );
	} finally {
		child.kill( 'SIGKILL' );
	}
} );

const php = spawnSync( process.env.WP_AGENT_SANDBOX_PHP || 'php', [ '-v' ] ).status === 0;

test( 'router answers its token, redirects directories and routes the rest to WordPress', { skip: ! php && 'php is not installed' }, async () => {
	const root = await mkdtemp( path.join( os.tmpdir(), 'wp-agent-sandbox-router-' ) );
	const port = await findAvailablePort( 9590 );
	await mkdir( path.join( root, 'wp-admin' ) );
	await writeFile( path.join( root, 'wp-admin', 'index.php' ), '<?php echo "admin";' );
	await writeFile( path.join( root, 'index.php' ), '<?php echo "wordpress:" . $_SERVER["REQUEST_URI"];' );
	await writeFile( path.join( root, 'style.css' ), 'body{}' );
	await writeFile( path.join( root, 'router.php' ), routerSource( 'token123' ) );
	const server = spawn( process.env.WP_AGENT_SANDBOX_PHP || 'php', [ '-S', `127.0.0.1:${ port }`, '-t', root, path.join( root, 'router.php' ) ], { stdio: 'ignore' } );
	const url = ( suffix ) => `http://127.0.0.1:${ port }${ suffix }`;
	try {
		for ( let attempt = 0; attempt < 50; attempt += 1 ) {
			try {
				await fetch( url( '/style.css' ) );
				break;
			} catch {
				await new Promise( ( resolve ) => setTimeout( resolve, 100 ) );
			}
		}
		assert.equal( await ( await fetch( url( '/__wp-agent-sandbox' ) ) ).text(), 'token123' );
		const redirect = await fetch( url( '/wp-admin?a=1' ), { redirect: 'manual' } );
		assert.equal( redirect.status, 301 );
		assert.equal( redirect.headers.get( 'location' ), '/wp-admin/?a=1' );
		assert.equal( await ( await fetch( url( '/wp-admin/' ) ) ).text(), 'admin' );
		assert.equal( await ( await fetch( url( '/style.css' ) ) ).text(), 'body{}' );
		assert.equal( await ( await fetch( url( '/hello-world/?x=1' ) ) ).text(), 'wordpress:/hello-world/?x=1' );
	} finally {
		server.kill( 'SIGKILL' );
		await rm( root, { recursive: true, force: true } );
	}
} );
