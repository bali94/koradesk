CREATE TABLE chat_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100), owner_id uuid NOT NULL,
 UNIQUE(organisation_id,id), FOREIGN KEY(organisation_id,owner_id) REFERENCES memberships(organisation_id,user_id));
CREATE TABLE chat_group_members (
 organisation_id uuid NOT NULL, group_id uuid NOT NULL, user_id uuid NOT NULL,
 PRIMARY KEY(organisation_id,group_id,user_id),
 FOREIGN KEY(organisation_id,group_id) REFERENCES chat_groups(organisation_id,id),
 FOREIGN KEY(organisation_id,user_id) REFERENCES memberships(organisation_id,user_id));
CREATE TABLE chat_files (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL REFERENCES organisations(id),
 name text NOT NULL, data bytea NOT NULL CHECK(octet_length(data) BETWEEN 1 AND 10485760), UNIQUE(organisation_id,id));
ALTER TABLE direct_messages DROP CONSTRAINT direct_messages_kind_check;
ALTER TABLE direct_messages ADD COLUMN file_id uuid;
ALTER TABLE direct_messages ADD FOREIGN KEY(organisation_id,file_id) REFERENCES chat_files(organisation_id,id);
ALTER TABLE direct_messages ADD CHECK(kind IN ('text','call_link','file'));
ALTER TABLE direct_messages ADD CHECK((kind='file')=(file_id IS NOT NULL));
CREATE TABLE group_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), organisation_id uuid NOT NULL, group_id uuid NOT NULL,
 sender_id uuid NOT NULL, kind text NOT NULL CHECK(kind IN ('text','call_link','file')),
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 4000), file_id uuid, created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(organisation_id,group_id) REFERENCES chat_groups(organisation_id,id),
 FOREIGN KEY(organisation_id,sender_id) REFERENCES memberships(organisation_id,user_id),
 FOREIGN KEY(organisation_id,file_id) REFERENCES chat_files(organisation_id,id),
 CHECK((kind='file')=(file_id IS NOT NULL)));
CREATE INDEX group_messages_history ON group_messages(organisation_id,group_id,created_at DESC);
CREATE TABLE presence_preferences (
 organisation_id uuid NOT NULL,user_id uuid NOT NULL,status text NOT NULL DEFAULT 'online' CHECK(status IN ('online','busy','offline')),
 PRIMARY KEY(organisation_id,user_id), FOREIGN KEY(organisation_id,user_id) REFERENCES memberships(organisation_id,user_id));
CREATE TABLE presence_sessions (
 organisation_id uuid NOT NULL,user_id uuid NOT NULL,token_hash text NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
 last_seen timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(organisation_id,user_id,token_hash),
 FOREIGN KEY(organisation_id,user_id) REFERENCES memberships(organisation_id,user_id));

