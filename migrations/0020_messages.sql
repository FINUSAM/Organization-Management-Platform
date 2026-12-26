-- What WhatsApp opens with when someone is contacted for a program. message is for those who have not answered yet,
-- reminder for those who said they are coming. Words in curly brackets, such as {name}, are filled in for each person.
ALTER TABLE programs ADD COLUMN message TEXT;
ALTER TABLE programs ADD COLUMN reminder TEXT;
