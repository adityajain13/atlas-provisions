-- The recipe library: recipes stored beside the seed set in shared. One row per recipe version, with the recipe as JSON
-- in data. Only approved rows are served; pending and rejected rows wait for review. status is checked on write.
CREATE TABLE recipes (
  id TEXT NOT NULL,
  version INTEGER NOT NULL,
  data TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'pending', 'rejected')),
  source TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (id, version)
);

CREATE INDEX idx_recipes_status ON recipes (status);
