CREATE TABLE notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organisation_id uuid NOT NULL, user_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('message','ticket')),
 target_type text NOT NULL CHECK(target_type IN ('peer','group','ticket')),
 target_id uuid NOT NULL, title text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz,
 FOREIGN KEY(organisation_id,user_id) REFERENCES memberships(organisation_id,user_id));
CREATE INDEX notifications_inbox ON notifications(organisation_id,user_id,created_at DESC);
CREATE INDEX notifications_unread ON notifications(organisation_id,user_id) WHERE read_at IS NULL;
CREATE FUNCTION notify_chat_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='direct_messages' THEN
  INSERT INTO notifications(organisation_id,user_id,kind,target_type,target_id,title)
  VALUES(NEW.organisation_id,NEW.recipient_id,'message','peer',NEW.sender_id,
   CASE WHEN NEW.kind='file' THEN 'Nouveau fichier privé' ELSE 'Nouveau message privé' END);
 ELSE
  INSERT INTO notifications(organisation_id,user_id,kind,target_type,target_id,title)
  SELECT NEW.organisation_id,m.user_id,'message','group',NEW.group_id,
   CASE WHEN NEW.kind='file' THEN 'Nouveau fichier dans un groupe' ELSE 'Nouveau message de groupe' END
  FROM chat_group_members m JOIN memberships u ON u.organisation_id=m.organisation_id AND u.user_id=m.user_id
  WHERE m.organisation_id=NEW.organisation_id AND m.group_id=NEW.group_id AND m.user_id<>NEW.sender_id AND u.role<>'requester';
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER direct_notification AFTER INSERT ON direct_messages FOR EACH ROW EXECUTE FUNCTION notify_chat_event();
CREATE TRIGGER group_notification AFTER INSERT ON group_messages FOR EACH ROW EXECUTE FUNCTION notify_chat_event();
CREATE FUNCTION notify_ticket_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_TABLE_NAME='comments' THEN
  INSERT INTO notifications(organisation_id,user_id,kind,target_type,target_id,title)
  SELECT NEW.organisation_id,m.user_id,'ticket','ticket',NEW.ticket_id,'Nouveau commentaire sur un ticket'
  FROM tickets t JOIN memberships m ON m.organisation_id=t.organisation_id
  WHERE t.organisation_id=NEW.organisation_id AND t.id=NEW.ticket_id
    AND m.user_id IN (t.created_by,t.assignee_id) AND m.user_id<>NEW.user_id;
 ELSE
  IF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id AND NEW.assignee_id IS NOT NULL THEN
   INSERT INTO notifications(organisation_id,user_id,kind,target_type,target_id,title)
   VALUES(NEW.organisation_id,NEW.assignee_id,'ticket','ticket',NEW.id,'Un ticket vous a été attribué');
  END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
   INSERT INTO notifications(organisation_id,user_id,kind,target_type,target_id,title)
   SELECT NEW.organisation_id,m.user_id,'ticket','ticket',NEW.id,'Le statut d’un ticket a changé'
   FROM memberships m WHERE m.organisation_id=NEW.organisation_id AND m.user_id IN (NEW.created_by,NEW.assignee_id);
  END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER comment_notification AFTER INSERT ON comments FOR EACH ROW EXECUTE FUNCTION notify_ticket_event();
CREATE TRIGGER ticket_notification AFTER UPDATE ON tickets FOR EACH ROW EXECUTE FUNCTION notify_ticket_event();
CREATE FUNCTION push_notification_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 PERFORM pg_notify('kora_notifications',json_build_object('org',NEW.organisation_id,'user',NEW.user_id)::text);
 RETURN NEW;
END $$;
CREATE TRIGGER push_notification AFTER INSERT OR UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION push_notification_event();
