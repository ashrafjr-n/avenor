-- The icon. A real app (not a script) so macOS can ask for the Desktop permission in its own name.
-- It stays in the background while the server runs, and leaves with it.
on launchOffice()
	try
		do shell script "/bin/bash " & quoted form of (POSIX path of (path to resource "launch.sh"))
	on error why
		activate
		display alert "AVENOR did not open" message why
		quit
	end try
end launchOffice
on run
	launchOffice()
end run
on reopen
	launchOffice()
end reopen
on idle
	try
		do shell script "/usr/bin/curl -s -m 3 http://127.0.0.1:4318/health"
	on error
		quit
	end try
	return 60
end idle
