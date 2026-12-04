-- design_events is append-only (CLAUDE.md trust rule 2): reject any UPDATE, DELETE or TRUNCATE.
CREATE OR REPLACE FUNCTION design_events_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'design_events is append-only: % is not allowed', TG_OP;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER design_events_no_update_delete
  BEFORE UPDATE OR DELETE ON design_events
  FOR EACH ROW EXECUTE FUNCTION design_events_append_only();
--> statement-breakpoint
CREATE TRIGGER design_events_no_truncate
  BEFORE TRUNCATE ON design_events
  FOR EACH STATEMENT EXECUTE FUNCTION design_events_append_only();
--> statement-breakpoint
-- Stored files never change: originals are immutable (trust rule 1).
CREATE OR REPLACE FUNCTION files_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' OR NEW.sha256 <> OLD.sha256 OR NEW.storage_key <> OLD.storage_key OR NEW.byte_size <> OLD.byte_size THEN
    RAISE EXCEPTION 'files rows are immutable';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER files_no_change
  BEFORE UPDATE OR DELETE ON files
  FOR EACH ROW EXECUTE FUNCTION files_immutable();
