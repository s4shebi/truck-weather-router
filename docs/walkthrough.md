# Loom walkthrough · 7 minutes 30 seconds

Open the verified public app, the GitHub repository, app.js, manage.py and a terminal with the tests ready. Close account tabs and notifications. Use Chrome at desktop width and speak at a conversational pace. Leave time to demonstrate each action.

### 0:00–0:40 · The decision

Show the opening map and the simulated weather label.

“Hi, I’m Shoaib. I built Truck Weather Router to help a driver compare roads by the weather they expect to encounter along the way. A departure forecast alone can miss a storm halfway through a long trip. Here I’m looking at Chicago to Denver. This first view uses saved route geometry and simulated weather so I can demonstrate different conditions consistently.”

### 0:40–1:35 · Compare the example

Click B, then C. Expand the selected route details and inspect an elevated-risk checkpoint. Return to the recommended route.

“The letters match the map and the list. Each option shows duration, mileage, estimated arrival and the worst checkpoint risk. I can follow the colored mileage strip and inspect a point for local conditions. A purple point means no travel, which excludes that whole option. If every route has one, the app recommends changing the departure instead of telling the driver to take a blocked route.”

### 1:35–2:25 · Forecast exploration

Toggle **Show all checkpoints**, then return to the selected route. Press play, pause, drag to +24 and +48 hours and switch the heatmap off and on.

“The dots use different times because the driver reaches them at different times. The surrounding heatmap answers another question. What does the whole corridor look like at one particular hour? I can play through the next two days or jump to a specific time. The ranking stays tied to the planned trip. To calculate a different departure I edit the trip.”

### 2:25–3:25 · Run a live trip

Click **Plan a live trip**. Enter **Chicago, IL** and **Denver, CO**, choose the next full hour in the displayed time zone, **36,000 lb** and **25 miles**. Show the 10 and 50 mile choices. Submit once.

“Django resolves the locations using Nominatim. OSRM returns driving alternatives and segment distances and durations. If there aren’t enough routes, the server tries additional waypoints and removes exact duplicates. It warns when fewer than three remain. Forecast requests go to Open-Meteo in batches. The header changes when the live comparison is ready.”

If a provider fails, show the error and retry once after waiting. Identify any example data accurately.

### 3:25–4:20 · Read the live result

Read the actual winning time and distance from the screen. Select an intermediate checkpoint, then another farther along. Show the different ETAs and the route details.

“I interpolate the time along the road using cumulative distances and durations. I include the destination even when the last segment is shorter than the selected interval. Each checkpoint uses the hourly forecast ending at or after arrival. Times are displayed in the browser’s time zone. Missing required forecast data stops the comparison so it can’t silently become low risk.”

### 4:20–5:20 · Explain the thresholds

Open **Risk guide**. Point to the table and load rules.

“The highest risk from wind, rain and snow wins. For example, 40 mph wind is high risk at 36,000 pounds. Above 40,000 pounds it becomes at least severe. At 45 mph a load over 30,000 pounds means no travel. At 55 mph that applies to any load. The weight cutoffs are strict. Rain above one inch per hour or snow above three inches per hour also prevents travel. At exactly those precipitation boundaries the classification is severe.”

### 5:20–6:10 · Explain ranking

Show summarizeRoute and rankRoutes in app.js.

“Each segment takes the worse of its two endpoints. I multiply risk by segment length to calculate a distance-weighted mean. After excluding no-travel routes, the first priority is the fewest severe miles. Then I compare high-risk miles, average risk and finally duration. When all routes have equally low weather exposure, the shortest drive wins. The details panel explains which comparison decided the result.”

### 6:10–7:00 · Architecture and tests

Show main.jsx, Map.jsx, manage.py and render.yaml. Run npm test and python -m unittest -v from the built project with its Python environment active.

“React manages the planner and Leaflet draws the routes and weather. Django handles the external services, request spacing, validation and a short-lived weather cache. A single Gunicorn worker keeps those limits coordinated. The tests cover boundaries, ranking, missing observations, provider errors and throttling. The browser smoke script also exercises all three intervals.”

### 7:00–7:30 · Limits and close

Return to the map and show the public URL.

“These are general driving routes. They don’t include truck clearance, road restrictions, rest requirements or every closure. This is a weather comparison aid. A driver still needs to verify road conditions and restrictions. The repository includes the setup steps, provider policies and validation commands. Thanks for taking a look.”
