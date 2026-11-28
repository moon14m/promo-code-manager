const { DynamoDBClient } = require('@aws-sdk/client-dynamodb');
const {
  DynamoDBDocumentClient, ScanCommand, GetCommand, PutCommand, UpdateCommand, DeleteCommand
} = require('@aws-sdk/lib-dynamodb');

const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
  marshallOptions: { removeUndefinedValues: true }
});

async function scanAll(tableName) {
  const items = [];
  let startKey;
  do {
    const result = await db.send(new ScanCommand({ TableName: tableName, ExclusiveStartKey: startKey }));
    items.push(...(result.Items || []));
    startKey = result.LastEvaluatedKey;
  } while (startKey);
  return items;
}

async function getItem(tableName, key) {
  const result = await db.send(new GetCommand({ TableName: tableName, Key: key }));
  return result.Item || null;
}

async function putNew(tableName, item, keyName) {
  try {
    await db.send(new PutCommand({
      TableName: tableName,
      Item: item,
      ConditionExpression: `attribute_not_exists(${keyName})`
    }));
    return true;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return false;
    throw error;
  }
}

async function putItem(tableName, item) {
  await db.send(new PutCommand({ TableName: tableName, Item: item }));
}

async function updateFields(tableName, key, fields, extra = {}) {
  const keyName = Object.keys(key)[0];
  const names = {};
  const values = { ...(extra.values || {}) };
  const sets = Object.entries(fields).map(([field, value], i) => {
    names[`#f${i}`] = field;
    values[`:v${i}`] = value;
    return `#f${i} = :v${i}`;
  });
  let condition = `attribute_exists(${keyName})`;
  if (extra.condition) condition += ` AND ${extra.condition}`;
  Object.assign(names, extra.names || {});
  try {
    const result = await db.send(new UpdateCommand({
      TableName: tableName,
      Key: key,
      UpdateExpression: `SET ${sets.join(', ')}`,
      ConditionExpression: condition,
      ExpressionAttributeNames: names,
      ExpressionAttributeValues: values,
      ReturnValues: 'ALL_NEW'
    }));
    return result.Attributes;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return null;
    throw error;
  }
}

async function deleteItem(tableName, key, condition, values) {
  try {
    await db.send(new DeleteCommand({
      TableName: tableName,
      Key: key,
      ConditionExpression: condition,
      ExpressionAttributeValues: values
    }));
    return true;
  } catch (error) {
    if (error.name === 'ConditionalCheckFailedException') return false;
    throw error;
  }
}

module.exports = { db, UpdateCommand, scanAll, getItem, putNew, putItem, updateFields, deleteItem };
