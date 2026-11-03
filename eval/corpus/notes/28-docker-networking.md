# Docker networking

Containers on the same user-defined bridge network can reach each other by service name. Publish a port with -p only when the host needs to reach the container. Use host networking only on Linux and only when the extra performance matters.
