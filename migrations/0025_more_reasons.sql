-- More reasons for not coming, in every area. They go after "Not in town", so "Priority Issue" stays last.
UPDATE reasons SET sort_order = sort_order + 6
  WHERE sort_order > (SELECT r.sort_order FROM reasons r WHERE r.area_id = reasons.area_id AND r.name = 'Not in town');
INSERT INTO reasons (area_id, name, sort_order)
  SELECT a.id, r.value, COALESCE((SELECT x.sort_order FROM reasons x WHERE x.area_id = a.id AND x.name = 'Not in town'),
    (SELECT COALESCE(MAX(x.sort_order), 0) FROM reasons x WHERE x.area_id = a.id)) + r.key + 1
  FROM areas a, json_each('["Not well","Academic commitments","Examination","Family issue","Personal reasons","On Work"]') r
  WHERE NOT EXISTS (SELECT 1 FROM reasons x WHERE x.area_id = a.id AND x.name = r.value);
