ALTER TABLE comments ADD COLUMN file_id uuid;
ALTER TABLE comments ADD FOREIGN KEY(organisation_id, file_id) REFERENCES chat_files(organisation_id, id);
