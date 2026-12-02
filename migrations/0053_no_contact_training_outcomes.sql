-- Expand training outcomes without rewriting any existing outcome rows.
CREATE TABLE phase6_situation_play_outcomes AS SELECT * FROM situation_play_outcomes;
CREATE TABLE phase6_situation_runner_outcomes AS SELECT * FROM situation_runner_outcomes;
CREATE TABLE phase6_situation_version_play_outcomes AS SELECT * FROM situation_version_play_outcomes;
CREATE TABLE phase6_situation_version_runner_outcomes AS SELECT * FROM situation_version_runner_outcomes;
DROP TABLE situation_runner_outcomes;
DROP TABLE situation_version_runner_outcomes;
DROP TABLE situation_play_outcomes;
DROP TABLE situation_version_play_outcomes;
CREATE TABLE situation_play_outcomes (
  situation_key TEXT PRIMARY KEY,
  play_result TEXT NOT NULL CHECK (play_result IN (
    'single', 'double', 'triple', 'home_run', 'ground_rule_double',
    'groundout', 'caught_fly', 'caught_line', 'sacrifice_bunt',
    'squeeze_bunt', 'sacrifice_fly', 'fielders_choice', 'double_play',
    'error', 'other', 'pitch', 'stolen_base', 'caught_stealing'
  )),
  batter_result TEXT NOT NULL CHECK (batter_result IN ('out', 'first', 'second', 'third', 'home', 'at_bat')),
  outs_recorded INTEGER NOT NULL DEFAULT 0 CHECK (outs_recorded BETWEEN 0 AND 3),
  batter_out_type TEXT CHECK (batter_out_type IS NULL OR batter_out_type IN ('force', 'tag', 'catch', 'batter_first', 'other')),
  batter_out_order INTEGER CHECK (batter_out_order IS NULL OR batter_out_order BETWEEN 1 AND 3),
  review_status TEXT NOT NULL DEFAULT 'ready' CHECK (review_status IN ('ready', 'needs_review')),
  FOREIGN KEY (situation_key) REFERENCES situations(key) ON DELETE CASCADE
);

CREATE TABLE situation_runner_outcomes (
  situation_key TEXT NOT NULL,
  starting_base TEXT NOT NULL CHECK (starting_base IN ('first', 'second', 'third')),
  runner_result TEXT NOT NULL CHECK (runner_result IN ('hold', 'second', 'third', 'home', 'out')),
  out_type TEXT CHECK (out_type IS NULL OR out_type IN ('force', 'tag', 'catch', 'batter_first', 'other')),
  out_order INTEGER CHECK (out_order IS NULL OR out_order BETWEEN 1 AND 3),
  tagged_up INTEGER NOT NULL DEFAULT 0 CHECK (tagged_up IN (0, 1)),
  PRIMARY KEY (situation_key, starting_base),
  FOREIGN KEY (situation_key) REFERENCES situation_play_outcomes(situation_key) ON DELETE CASCADE
);

CREATE TABLE situation_version_play_outcomes (
  situation_key TEXT NOT NULL,
  situation_revision INTEGER NOT NULL,
  play_result TEXT NOT NULL CHECK (play_result IN (
    'single', 'double', 'triple', 'home_run', 'ground_rule_double',
    'groundout', 'caught_fly', 'caught_line', 'sacrifice_bunt',
    'squeeze_bunt', 'sacrifice_fly', 'fielders_choice', 'double_play',
    'error', 'other', 'pitch', 'stolen_base', 'caught_stealing'
  )),
  batter_result TEXT NOT NULL CHECK (batter_result IN ('out', 'first', 'second', 'third', 'home', 'at_bat')),
  outs_recorded INTEGER NOT NULL DEFAULT 0 CHECK (outs_recorded BETWEEN 0 AND 3),
  batter_out_type TEXT CHECK (batter_out_type IS NULL OR batter_out_type IN ('force', 'tag', 'catch', 'batter_first', 'other')),
  batter_out_order INTEGER CHECK (batter_out_order IS NULL OR batter_out_order BETWEEN 1 AND 3),
  review_status TEXT NOT NULL DEFAULT 'ready' CHECK (review_status IN ('ready', 'needs_review')),
  PRIMARY KEY (situation_key, situation_revision),
  FOREIGN KEY (situation_key, situation_revision)
    REFERENCES situation_versions(situation_key, revision) ON DELETE CASCADE
);

CREATE TABLE situation_version_runner_outcomes (
  situation_key TEXT NOT NULL,
  situation_revision INTEGER NOT NULL,
  starting_base TEXT NOT NULL CHECK (starting_base IN ('first', 'second', 'third')),
  runner_result TEXT NOT NULL CHECK (runner_result IN ('hold', 'second', 'third', 'home', 'out')),
  out_type TEXT CHECK (out_type IS NULL OR out_type IN ('force', 'tag', 'catch', 'batter_first', 'other')),
  out_order INTEGER CHECK (out_order IS NULL OR out_order BETWEEN 1 AND 3),
  tagged_up INTEGER NOT NULL DEFAULT 0 CHECK (tagged_up IN (0, 1)),
  PRIMARY KEY (situation_key, situation_revision, starting_base),
  FOREIGN KEY (situation_key, situation_revision)
    REFERENCES situation_version_play_outcomes(situation_key, situation_revision) ON DELETE CASCADE
);

INSERT INTO situation_play_outcomes SELECT * FROM phase6_situation_play_outcomes;
DROP TABLE phase6_situation_play_outcomes;
INSERT INTO situation_runner_outcomes SELECT * FROM phase6_situation_runner_outcomes;
DROP TABLE phase6_situation_runner_outcomes;
INSERT INTO situation_version_play_outcomes SELECT * FROM phase6_situation_version_play_outcomes;
DROP TABLE phase6_situation_version_play_outcomes;
INSERT INTO situation_version_runner_outcomes SELECT * FROM phase6_situation_version_runner_outcomes;
DROP TABLE phase6_situation_version_runner_outcomes;
