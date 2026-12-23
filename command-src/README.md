# Profiling Command Centre

The Suite serves the checked-in `../command-centre.html`, `../js/command-centre.js` and `../css/command-centre.css`. To rebuild the two generated assets after editing this folder, use Node 22.13+ here and run `npm install`, then `npm run build`. The build needs no credentials. The Suite's existing `BILAuth` signs requests to `/api/command-cases`. Keep that route and all account data out of the offline cache.
