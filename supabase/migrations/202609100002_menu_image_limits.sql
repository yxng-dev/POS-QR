-- New uploads are resized by the app; enforce a final cap at Storage too.
-- Existing objects remain available and are not modified.
update storage.buckets
set file_size_limit = 1048576,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/avif']
where id = 'menu-images';
