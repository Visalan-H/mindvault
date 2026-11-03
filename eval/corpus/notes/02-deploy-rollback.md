# Deploy checklist and how to roll back

Before each deploy, tag the release in git and take a database snapshot. Deploy to staging first and watch the error rate for ten minutes. If the error rate climbs, roll back by redeploying the previous tag. A failed deploy must never run the migration twice, so mark the migration as applied only after the deploy succeeds.
