-- Remove an unused private-schema quota helper from the initial setup iteration.
drop function if exists pca_private.consume_discussion(uuid, integer);
drop schema if exists pca_private;
