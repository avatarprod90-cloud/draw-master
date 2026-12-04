-- 006_replace_draw_posters.sql
-- Replaces all promotional draw posters across the 9 official draws with the final poster set.

UPDATE draws SET poster_url = '/assets/aistudio/f0d35944-f61d-43eb-bca9-8a6fc6e5ae15_01389c84.png' WHERE campaign_code = 'BL-DLD-001';
UPDATE draws SET poster_url = '/assets/aistudio/8f676e0f-550b-4187-a3a0-d5e1aa43c75d_d4945665.png' WHERE campaign_code = 'BL-MDC-002';
UPDATE draws SET poster_url = '/assets/aistudio/1b8a2282-48a4-4afe-8336-33331dacd398_7e800e44.png' WHERE campaign_code = 'BL-DPD-003';
UPDATE draws SET poster_url = '/assets/aistudio/bf322e08-240b-4601-8738-c36f42e1976e_ca81b77e.png' WHERE campaign_code = 'BL-HHS-004';
UPDATE draws SET poster_url = '/assets/aistudio/118cd321-af33-4edb-80f2-3e429ddf071a_3fc019bb.png' WHERE campaign_code = 'BL-RPC-005';
UPDATE draws SET poster_url = '/assets/aistudio/6293a988-4325-45fc-84dc-3b91afe1c6ef_fad2c7cf.png' WHERE campaign_code = 'BL-WEC-006';
UPDATE draws SET poster_url = '/assets/aistudio/9fe3a703-3858-4238-b86f-59d5e8511abf_22260c04.png' WHERE campaign_code = 'BL-LCP-007';
UPDATE draws SET poster_url = '/assets/aistudio/2c0ae774-621e-45ab-9057-wdwed_d86c95e6.png' WHERE campaign_code = 'BL-FF-008';
UPDATE draws SET poster_url = '/assets/aistudio/7f954c73-f4f6-422f-844b-zxas_e52a1c5a.png' WHERE campaign_code = 'BL-LR-009';
