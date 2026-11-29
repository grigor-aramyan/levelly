## Context

need to create a logic for identifying type-1 and type-2 levels according to the doc in `docs`. check it first, pull all the parameters associated that will need fine-tuning down the road and place them inside `.env.example` then load them from the file at the start of the program, don't hardcode.

we will be using postgres database, use pgpool to create and use clients for it. make it a singleton, one pool initilized at the start and used everywhere

create appropriate typed entities for levels, if needed, to keep track of their changes and validation rules inside the code

## Data feed

we will be getting OHLC price data from twelve data API. at 7:00 utc each day background task/cron job fetches EUR/USD and GBP/USD data for last 48 days + 10 warmup bars before them in 4 hour timeframe, for last 12 days + 10 warmup bars before them for 1 hour timeframe and for last 3 days + 10 warmup bars before them for 15 min timeframe. only trading days count so if there are holiday days or weekends they should not be included into further calculations. at 7:00 am utc fetched price feed is stored inside local db, no further calculations needed at this time. simple db table with price bars related columns, start and end times, created_at and updated_at will do. also include instrument name or ticker and timeframe enum. every time before fetching check already stored bars - if last stored bars are dated from 2 days ago, no need to fetch the entire feed needed for calculations again, fetch the remaining/latest 2 days.

at 11 am utc every day cron should fetch the remaining bars for current day across all 3 timeframes across all outstanding instruments, store them inside db and perform needed calculations. details about how levels should be identified, what statuses they should have, what db scheme or entities they will represent are presented in the `docs`. same process repeats at 3 pm utc and 7 pm utc every day. so 7:00 to 19:00 utc trading window

calculations are made based on stored bars from previous days (limited to the time windows noted above for every timeframe, so a rolling window considering every day fetched data will be added to the already stored bars) plus bars fetched for the current day. so first calculation of the day at 11:00 is based on previous days bars plus bars for the current day spanning 7:00 - 11:00 time window.

## Architecture

background task or cron performing operations (data fetch, calculations) described above only stores resulted price bars/levels in the database in an atomic transaction. it doesn't return anything to the client, nor this logic is exposed to the outside world. api endpoint for levels only returns back what is already stored inside db. it doesn't perform any new calculations. the need for atomic transaction arises from this fact, clients should not fetch levels that are "half-updated" if requests happened to exactly match the time when cron will perform it's calculations. so either clients are fetching levels from previous cron run or they are fetching already updated levels. merging logic described in the `docs` should be enough for now to replace "old" levels with the new ones in the db at the time of calculations so the client requests getting levels from the db should be fine

## Out of scope

- agentic workflows, everything is code-based calculation for now