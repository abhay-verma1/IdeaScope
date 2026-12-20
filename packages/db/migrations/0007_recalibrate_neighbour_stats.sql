-- Neighbour stats are now computed from each project's short, idea-like description
-- (name + summary + topics) instead of its full README, so the uniqueness calibration
-- measures corpus projects the same way it measures user ideas. Measured on 200 repos,
-- full READMEs sat ~0.013 higher at the median, which made every idea look less crowded.
-- Clearing the old rows makes the worker recompute them with the new method.
DELETE FROM "neighbour_stats";
