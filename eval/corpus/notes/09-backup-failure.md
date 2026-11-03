# Nightly backup failed

The nightly backup failed on Monday because the disk on the backup host filled up. Old backup archives were never pruned. Fix: keep fourteen daily backups and four weekly ones, and alert when the disk is above 80 percent. Test a restore from backup once a month.
