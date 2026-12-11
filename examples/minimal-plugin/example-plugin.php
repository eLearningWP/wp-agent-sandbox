<?php
/**
 * Plugin Name: WP Agent Sandbox Example
 * Description: Minimal plugin used by the sandbox smoke tests.
 * Version: 0.1.0
 */

defined( 'ABSPATH' ) || exit;

add_action(
	'rest_api_init',
	function () {
		register_rest_route(
			'example/v1',
			'/ping',
			array(
				'methods'             => 'GET',
				'callback'            => fn() => array( 'pong' => true ),
				'permission_callback' => '__return_true',
			)
		);
	}
);
