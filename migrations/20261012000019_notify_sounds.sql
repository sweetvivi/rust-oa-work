INSERT OR IGNORE INTO system_settings(key, value) VALUES (
    'notify_sounds',
    '{"volume":0.5,"items":[{"kind":"ticket_arrived","enabled":true,"frequency":880,"repeat":2},{"kind":"ticket_assist","enabled":true,"frequency":740,"repeat":2},{"kind":"ticket_assigned","enabled":true,"frequency":660,"repeat":2},{"kind":"ticket_status","enabled":true,"frequency":523,"repeat":1},{"kind":"ticket_urge","enabled":true,"frequency":988,"repeat":3},{"kind":"ticket_urgent","enabled":true,"frequency":1319,"repeat":3},{"kind":"ai_ops","enabled":true,"frequency":1047,"repeat":2},{"kind":"system","enabled":true,"frequency":440,"repeat":1}]}'
);
