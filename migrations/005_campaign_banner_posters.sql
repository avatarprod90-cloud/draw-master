-- 005_campaign_banner_posters.sql
-- Updates unedited seeded campaign posters to the 2048x711 wide banners and 1378x1142 landscape posters.

UPDATE draws
SET poster_url = '/assets/aistudio/f0d35944-f61d-43eb-bca9-8a6fc6e5ae15_01389c84.png'
WHERE campaign_code = 'BL-DLD-001'
  AND poster_url = '/assets/aistudio/01_Daily_Lucky_Draw_963fd40a.png';

UPDATE draws
SET poster_url = '/assets/aistudio/9e603592-9c06-41bb-99f9-728390fb3fc8_ecbeeb8e.png'
WHERE campaign_code = 'BL-MDC-002'
  AND poster_url = '/assets/aistudio/02_Match_Day_Challenge_8a7df593.png';

UPDATE draws
SET poster_url = '/assets/aistudio/41050c8b-19ed-4afb-8db2-5aad364834ee_ff0cbd77.png'
WHERE campaign_code = 'BL-HHS-004'
  AND poster_url = '/assets/aistudio/04_Happy_Hour_8d2e5b0a.png';

UPDATE draws
SET poster_url = '/assets/aistudio/579fdec3-f718-4916-a463-1408b0847e1d_24a575b7.png'
WHERE campaign_code = 'BL-RPC-005'
  AND poster_url = '/assets/aistudio/05_Regular_Punters_Club_e85002a7.png';

UPDATE draws
SET poster_url = '/assets/aistudio/6ce24d45-42dd-4a1d-8e1a-ac967118f19e_22fb4173.png'
WHERE campaign_code = 'BL-LCP-007'
  AND poster_url = '/assets/aistudio/07_Lucky_Customer_0604ef17.png';
